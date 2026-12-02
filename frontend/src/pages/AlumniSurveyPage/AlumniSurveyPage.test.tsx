import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import AlumniSurveyPage from "./AlumniSurveyPage";
import { ApiError } from "../../lib/api/api";
import {
  getMySurvey,
  getSkillCatalog,
  submitSurvey,
  type SurveyResponse,
} from "../../lib/api/survey";

const navigateMock = vi.fn();

vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock("../../lib/api/survey", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/api/survey")>()),
  getMySurvey: vi.fn(),
  getSkillCatalog: vi.fn(),
  submitSurvey: vi.fn(),
}));

const SAVED: SurveyResponse = {
  id: "1",
  current_job_title: "Junior Software Engineer",
  industry: "software",
  top_skills: ["Amazon Web Services AWS software"],
  preparedness_rating: 4,
  platform_helpfulness_rating: 5,
  suggested_skills: ["Rust"],
  platform_feedback: "Great.",
  submitted_at: "2026-11-11T15:04:05Z",
};

const CATALOG = [
  { name: "Amazon Web Services AWS software", label: "AWS" },
  { name: "Structured query language SQL", label: "SQL" },
  ...Array.from({ length: 10 }, (_, n) => ({
    name: `Tool name ${n}`,
    label: `Tool ${n}`,
  })),
];

const TITLE = "What is your current job title?";
const INDUSTRY = "What industry do you work in?";
const TOP_SKILLS = "Which skills do you use most in your job?";
const PREPARED = "How prepared did you feel for your first job?";
const HELPED = "How much did GradPace help you get there?";
const SUGGESTED = "Which newer skills should students focus on?";
const FEEDBACK = /how was your experience with gradpace/i;

function apiError(status: number, data: unknown = null) {
  return new ApiError(status, data, "Something went wrong.");
}

function renderPage() {
  render(
    <MemoryRouter>
      <AlumniSurveyPage />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

async function renderForm() {
  const user = renderPage();
  await screen.findByLabelText(TOP_SKILLS);
  return user;
}

async function pickSkill(user: UserEvent, label: string) {
  await user.type(screen.getByLabelText(TOP_SKILLS), label);
  await user.click(screen.getByRole("button", { name: label }));
}

function rate(user: UserEvent, legend: string, value: string) {
  const group = screen.getByRole("group", { name: legend });
  return user.click(within(group).getByRole("radio", { name: value }));
}

async function fillForm(user: UserEvent) {
  await user.type(screen.getByLabelText(TITLE), "  Developer ");
  await user.selectOptions(screen.getByLabelText(INDUSTRY), "software");
  await pickSkill(user, "AWS");
  await pickSkill(user, "SQL");
  await rate(user, PREPARED, "4");
  await rate(user, HELPED, "5");
  await user.type(screen.getByLabelText(SUGGESTED), "Rust{Enter}");
  await user.type(screen.getByLabelText(FEEDBACK), " Great. ");
}

function submitButton() {
  return screen.getByRole("button", { name: "Submit survey" });
}

describe("AlumniSurveyPage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getMySurvey).mockRejectedValue(apiError(404));
    vi.mocked(getSkillCatalog).mockResolvedValue(CATALOG);
    vi.mocked(submitSurvey).mockResolvedValue(SAVED);
  });

  describe("loading", () => {
    it("shows the form when the survey isn't submitted (404)", async () => {
      await renderForm();

      expect(submitButton()).toBeInTheDocument();
      expect(screen.getByText(/every question is required/i)).toBeInTheDocument();
      expect(screen.getByLabelText(INDUSTRY)).toHaveDisplayValue(
        "Select an industry",
      );
      expect(screen.getByText("0 / 2000")).toBeInTheDocument();
    });

    it("shows the thank-you when already submitted (200)", async () => {
      vi.mocked(getMySurvey).mockResolvedValue(SAVED);
      renderPage();

      expect(
        await screen.findByText("Thanks for taking the survey!"),
      ).toBeInTheDocument();
      expect(screen.getByText("Nov 11, 2026")).toBeInTheDocument();
      expect(screen.getByText("Junior Software Engineer")).toBeInTheDocument();
      expect(screen.getByText("Software / Tech")).toBeInTheDocument();
      expect(screen.getByText("4 out of 5")).toBeInTheDocument();
      expect(screen.getByText("5 out of 5")).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "Back to your profile" }),
      ).toHaveAttribute("href", "/profile");
    });

    it("turns away accounts that aren't alumni (403)", async () => {
      vi.mocked(getMySurvey).mockRejectedValue(apiError(403));
      renderPage();

      expect(
        await screen.findByText("The alumni survey is only for alumni accounts."),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "Go to your profile" }),
      ).toHaveAttribute("href", "/profile");
    });

    it("goes to /login when logged out (401)", async () => {
      vi.mocked(getMySurvey).mockRejectedValue(apiError(401));
      renderPage();

      await waitFor(() =>
        expect(navigateMock).toHaveBeenCalledWith("/login", { replace: true }),
      );
    });

    it("shows a message for any other error", async () => {
      vi.mocked(getMySurvey).mockRejectedValue(apiError(500));
      renderPage();

      expect(
        await screen.findByText(/could not load the survey/i),
      ).toBeInTheDocument();
    });
  });

  describe("submitting", () => {
    it("sends the answers and shows the thank-you", async () => {
      const user = await renderForm();
      await fillForm(user);
      await user.click(submitButton());

      expect(
        await screen.findByText("Thanks for taking the survey!"),
      ).toBeInTheDocument();
      expect(submitSurvey).toHaveBeenCalledTimes(1);
      expect(submitSurvey).toHaveBeenCalledWith({
        current_job_title: "Developer",
        industry: "software",
        top_skills: [
          "Amazon Web Services AWS software",
          "Structured query language SQL",
        ],
        preparedness_rating: 4,
        platform_helpfulness_rating: 5,
        suggested_skills: ["Rust"],
        platform_feedback: "Great.",
      });
    });

    it("disables the button while sending", async () => {
      vi.mocked(submitSurvey).mockReturnValue(new Promise(() => {}));
      const user = await renderForm();
      await fillForm(user);
      await user.click(submitButton());

      expect(
        screen.getByRole("button", { name: "Submitting..." }),
      ).toBeDisabled();
    });

    it("blocks missing answers with an error under each one", async () => {
      const user = await renderForm();
      // Only spaces doesn't count as an answer
      await user.type(screen.getByLabelText(TITLE), "   ");
      await user.click(submitButton());

      expect(submitSurvey).not.toHaveBeenCalled();
      expect(screen.getByLabelText(TITLE)).toHaveAccessibleDescription(
        "Enter your current job title.",
      );
      expect(screen.getByLabelText(INDUSTRY)).toHaveAccessibleDescription(
        "Select an industry.",
      );
      expect(screen.getByLabelText(TOP_SKILLS)).toHaveAccessibleDescription(
        /Pick at least one skill\./,
      );
      for (const legend of [PREPARED, HELPED]) {
        expect(
          screen.getByRole("group", { name: legend }),
        ).toHaveAccessibleDescription(/Pick a rating\./);
      }
      expect(screen.getByLabelText(SUGGESTED)).toHaveAccessibleDescription(
        /Add at least one skill\./,
      );
      expect(screen.getByLabelText(FEEDBACK)).toHaveAccessibleDescription(
        "Enter your feedback.",
      );
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Please fix the answers marked above.",
      );

      // Answering clears the error
      await user.type(screen.getByLabelText(TITLE), "Developer");
      expect(
        screen.queryByText("Enter your current job title."),
      ).not.toBeInTheDocument();
    });

    it("blocks a suggested skill that was typed but not added", async () => {
      const user = await renderForm();
      await fillForm(user);
      await user.type(screen.getByLabelText(SUGGESTED), "Go");
      await user.click(submitButton());

      expect(
        screen.getByText("Add this skill or clear the box."),
      ).toBeInTheDocument();
      expect(submitSurvey).not.toHaveBeenCalled();
    });

    it("shows the server's errors under their fields", async () => {
      vi.mocked(submitSurvey).mockRejectedValue(
        apiError(400, {
          top_skills: ["Not in the skill catalog: AWS."],
          suggested_skills: { 0: ["That skill is too long."] },
        }),
      );
      const user = await renderForm();
      await fillForm(user);
      await user.click(submitButton());

      await screen.findByText("Not in the skill catalog: AWS.");
      expect(screen.getByLabelText(TOP_SKILLS)).toHaveAccessibleDescription(
        /Not in the skill catalog: AWS\./,
      );
      expect(screen.getByLabelText(SUGGESTED)).toHaveAccessibleDescription(
        /That skill is too long\./,
      );
      expect(submitButton()).toBeEnabled();
    });

    it("shows the thank-you if it was already submitted", async () => {
      vi.mocked(submitSurvey).mockRejectedValue(
        apiError(400, { detail: "Survey already submitted." }),
      );
      const user = await renderForm();
      await fillForm(user);
      vi.mocked(getMySurvey).mockResolvedValue(SAVED);
      await user.click(submitButton());

      expect(
        await screen.findByText("Thanks for taking the survey!"),
      ).toBeInTheDocument();
      expect(getMySurvey).toHaveBeenCalledTimes(2);
    });

    it("keeps the answers after any other error", async () => {
      vi.mocked(submitSurvey).mockRejectedValue(apiError(500));
      const user = await renderForm();
      await fillForm(user);
      await user.click(submitButton());

      expect(
        await screen.findByText(/could not submit the survey/i),
      ).toBeInTheDocument();
      expect(screen.getByLabelText(TITLE)).toHaveValue("  Developer ");
      expect(submitButton()).toBeEnabled();
    });

    it("goes to /login if the login ran out (401)", async () => {
      vi.mocked(submitSurvey).mockRejectedValue(apiError(401));
      const user = await renderForm();
      await fillForm(user);
      await user.click(submitButton());

      await waitFor(() =>
        expect(navigateMock).toHaveBeenCalledWith("/login", { replace: true }),
      );
    });

    it("turns away an account that is no longer alumni (403)", async () => {
      vi.mocked(submitSurvey).mockRejectedValue(apiError(403));
      const user = await renderForm();
      await fillForm(user);
      await user.click(submitButton());

      expect(
        await screen.findByText("The alumni survey is only for alumni accounts."),
      ).toBeInTheDocument();
    });
  });

  describe("top skills", () => {
    it("shows a loading line until the catalog arrives", async () => {
      vi.mocked(getSkillCatalog).mockReturnValue(new Promise(() => {}));
      renderPage();

      expect(await screen.findByText("Loading skills...")).toBeInTheDocument();
    });

    it("shows an error if the catalog can't be loaded", async () => {
      vi.mocked(getSkillCatalog).mockRejectedValue(apiError(500));
      renderPage();

      expect(
        await screen.findByText(/could not load the skills/i),
      ).toBeInTheDocument();
    });

    it("shows at most 8 matches and leaves out picked skills", async () => {
      const user = await renderForm();
      const search = screen.getByLabelText(TOP_SKILLS);

      await user.type(search, "tool");
      const list = screen.getByRole("list", { name: "Matching skills" });
      expect(within(list).getAllByRole("button")).toHaveLength(8);

      await user.click(within(list).getByRole("button", { name: "Tool 0" }));
      await user.type(search, "tool 0");
      expect(screen.getByText("No matching skills.")).toBeInTheDocument();
    });

    it("stops at 5, and removing one allows another", async () => {
      const user = await renderForm();
      for (const n of [0, 1, 2, 3, 4]) await pickSkill(user, `Tool ${n}`);

      const search = screen.getByLabelText(TOP_SKILLS);
      expect(search).toBeDisabled();

      await user.click(screen.getByRole("button", { name: "Remove Tool 2" }));
      expect(search).toBeEnabled();
      expect(screen.queryByText("Tool 2")).not.toBeInTheDocument();
      await pickSkill(user, "SQL");
      expect(search).toBeDisabled();
    });

    it("doesn't submit on Enter", async () => {
      const user = await renderForm();
      await user.type(screen.getByLabelText(TOP_SKILLS), "AWS{Enter}");

      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(submitSurvey).not.toHaveBeenCalled();
    });
  });

  describe("suggested skills", () => {
    it("adds on Enter, trimmed, without submitting", async () => {
      const user = await renderForm();
      const input = screen.getByLabelText(SUGGESTED);
      await user.type(input, "  Rust {Enter}");

      expect(screen.getByText("Rust")).toBeInTheDocument();
      expect(input).toHaveValue("");
      // A submit would have shown the missing answers
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(submitSurvey).not.toHaveBeenCalled();
    });

    it("refuses a repeat in another case", async () => {
      const user = await renderForm();
      const input = screen.getByLabelText(SUGGESTED);
      await user.type(input, "Rust{Enter}");
      await user.type(input, "rUST");
      await user.click(screen.getByRole("button", { name: "Add" }));

      expect(screen.getByText("You already added that skill.")).toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: /^Remove/ })).toHaveLength(1);
    });

    it("stops at 5, and removing one allows another", async () => {
      const user = await renderForm();
      const input = screen.getByLabelText(SUGGESTED);
      for (const skill of ["A", "B", "C", "D", "E"]) {
        await user.type(input, `${skill}{Enter}`);
      }
      expect(input).toBeDisabled();
      expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();

      await user.click(screen.getByRole("button", { name: "Remove C" }));
      expect(input).toBeEnabled();
    });
  });

  it("counts the feedback characters", async () => {
    await renderForm();
    const feedback = screen.getByLabelText(FEEDBACK);
    fireEvent.change(feedback, { target: { value: "Hello" } });

    expect(screen.getByText("5 / 2000")).toBeInTheDocument();
    expect(feedback).toHaveAttribute("maxLength", "2000");
  });
});
