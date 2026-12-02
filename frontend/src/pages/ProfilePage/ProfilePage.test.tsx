import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import ProfilePage from "./ProfilePage";
import { knownMe, rememberMe } from "../../lib/api/me";

const navigateMock = vi.fn();

vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return { ...actual, useNavigate: () => navigateMock };
});

const READINESS = {
  overall_readiness_score: 50.07,
  skill_groups: {
    points: 20.91,
    out_of: 50,
    groups: [
      {
        key: "language",
        name: "Main language",
        points: 8.62,
        out_of: 8.62,
        best_tool: "Java",
        level: "Project ready",
      },
      {
        key: "cloud",
        name: "Cloud",
        points: 0,
        out_of: 4.31,
        best_tool: null,
        level: null,
      },
    ],
  },
  courses: {
    points: 29.17,
    out_of: 50,
    list: [
      { code: "CS 151", name: "Intro", taken: true },
      { code: "CS 450", name: "Database Concepts", taken: false },
    ],
  },
  certificates: { bonus: 5, max_bonus: 10, counted: ["CompTIA Security+"] },
  benchmark: { location: "Norfolk, VA", postings_used: 21 },
};

// The profile request gets `response`; the demo readiness request gets
// READINESS when the profile exists, otherwise the same error.
function stubProfileResponse(response: {
  ok: boolean;
  status: number;
  body: unknown;
}) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation((url: string) => {
      const body =
        url.includes("/api/benchmark/me/") && response.ok
          ? READINESS
          : response.body;
      return Promise.resolve({
        ok: response.ok,
        status: response.status,
        json: () => Promise.resolve(body),
      });
    }),
  );
}

describe("ProfilePage", () => {
  beforeEach(() => {
    navigateMock.mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders the fetched profile fields", async () => {
    stubProfileResponse({
      ok: true,
      status: 200,
      body: {
        first_name: "Ada",
        last_name: "Lovelace",
        student_id: "S123",
        uni: "State University",
        major: "Computer Science",
        location: "Remote",
      },
    });

    render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole("heading", { level: 2, name: "Ada Lovelace" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Welcome back, Ada")).toBeInTheDocument();
    expect(screen.getByText("ID S123")).toBeInTheDocument();
    expect(screen.getByText("State University")).toBeInTheDocument();
    expect(screen.getByText("Computer Science")).toBeInTheDocument();
    expect(screen.getByText("Remote")).toBeInTheDocument();
  });

  it("shows the demo readiness score and what makes it up", async () => {
    stubProfileResponse({
      ok: true,
      status: 200,
      body: { first_name: "Ada", last_name: "Lovelace", readiness_score: 12 },
    });

    render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
    );

    // The gauge shows the demo score, not the profile's stored readiness_score
    expect(await screen.findByText("50")).toBeInTheDocument();
    expect(screen.getByText("Getting started")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Skills" })).toHaveAttribute(
      "aria-valuenow",
      "42",
    );
    expect(screen.getByText("1 of 2 taken")).toBeInTheDocument();
    expect(screen.getByText("CompTIA Security+")).toBeInTheDocument();
    expect(screen.getByText(/based on 21 software developer job postings in norfolk, va/i)).toBeInTheDocument();
    // Removed cards
    expect(screen.queryByText("Graduation status")).not.toBeInTheDocument();
    expect(screen.queryByText("Profile completeness")).not.toBeInTheDocument();
    expect(screen.queryByText("Student record")).not.toBeInTheDocument();
    expect(screen.queryByText("What to work on next")).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Update skills & courses" }),
    ).toHaveAttribute("href", "/profileSetup");
  });

  it("shows the skill breakdown in a pop-up", async () => {
    stubProfileResponse({
      ok: true,
      status: 200,
      body: { first_name: "Ada", last_name: "Lovelace" },
    });
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
    );

    const open = await screen.findByRole("button", {
      name: "View skill breakdown",
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(open);
    const dialog = screen.getByRole("dialog", { name: "Skill breakdown" });
    expect(within(dialog).getByText("Java - Project ready")).toBeInTheDocument();
    expect(within(dialog).getByText("Not started")).toBeInTheDocument();
    expect(
      within(dialog).getByRole("progressbar", { name: "Cloud" }),
    ).toHaveAttribute("aria-valuenow", "0");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(open);
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("redirects to /profileSetup when no profile exists yet (404)", async () => {
    stubProfileResponse({ ok: false, status: 404, body: null });

    render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
    );

    await vi.waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith("/profileSetup", {
        replace: true,
      }),
    );
  });

  it("redirects to /login when unauthenticated (401)", async () => {
    stubProfileResponse({ ok: false, status: 401, body: null });

    render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
    );

    await vi.waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith("/login", { replace: true }),
    );
  });
});

const SURVEY_URL = "/api/survey/alumni/";
const CONVERT_URL = "/api/auth/convert-to-alumni/";

type Reply = { status: number; body: unknown };

const STUDENT = {
  first_name: "Ada",
  last_name: "Lovelace",
  student_id: "S123",
  uni: "State University",
  major: "Computer Science",
  location: "Remote",
  graduated: false,
};
const ALUM = { ...STUDENT, graduated: true };

const SUBMITTED: Reply = {
  status: 200,
  body: { id: "1", submitted_at: "2026-11-11T15:04:05Z" },
};
const NOT_SUBMITTED: Reply = { status: 404, body: null };

// A fake backend. A successful convert makes the user an alum, so later
// requests return the alumni versions.
function stubBackend({
  graduated = false,
  survey = NOT_SUBMITTED,
  convert = {
    status: 200,
    body: { role: "alumni", graduation_date: "2026-05-09" },
  },
  failAfterConvert = false,
}: {
  graduated?: boolean;
  survey?: Reply;
  convert?: Reply;
  failAfterConvert?: boolean;
} = {}) {
  let converted = graduated;

  function reply(url: string): Reply {
    if (url.includes(CONVERT_URL)) {
      if (convert.status === 200) converted = true;
      return convert;
    }
    if (url.includes(SURVEY_URL)) return survey;
    if (url.includes("/api/benchmark/me/")) {
      return { status: 200, body: READINESS };
    }
    if (failAfterConvert && converted) return { status: 500, body: null };
    if (url.includes("/api/auth/me/")) {
      return {
        status: 200,
        body: {
          email: "ada@example.com",
          email_verified: true,
          role: converted ? "alumni" : "student",
          email_verification_required: true,
        },
      };
    }
    return { status: 200, body: converted ? ALUM : STUDENT };
  }

  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation((url: string) => {
      const { status, body } = reply(url);
      return Promise.resolve({
        ok: status < 400,
        status,
        json: () => Promise.resolve(body),
        text: () => Promise.resolve(JSON.stringify(body)),
      });
    }),
  );
}

function callsTo(path: string) {
  return vi.mocked(fetch).mock.calls.filter(([url]) =>
    String(url).includes(path),
  );
}

function renderPage() {
  render(
    <MemoryRouter>
      <ProfilePage />
    </MemoryRouter>,
  );
}

describe("ProfilePage for students and alumni", () => {
  beforeEach(() => {
    localStorage.setItem("access", "token");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    rememberMe(null);
  });

  async function openConvert() {
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Convert to alumni" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Convert to alumni" });
    return {
      user,
      dialog,
      input: within(dialog).getByLabelText("Graduation date"),
      submit: within(dialog).getByRole("button", { name: "Convert" }),
    };
  }

  it("shows a student the convert button and no survey", async () => {
    stubBackend();
    renderPage();

    expect(
      await screen.findByRole("button", { name: "Convert to alumni" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Student")).toBeInTheDocument();
    expect(screen.getByText("Student profile")).toBeInTheDocument();
    expect(screen.queryByText("Graduated")).not.toBeInTheDocument();
    expect(screen.queryByText("Alumni survey")).not.toBeInTheDocument();
    expect(callsTo(SURVEY_URL)).toHaveLength(0);
  });

  it("shows an alum the alumni labels and a link to the survey", async () => {
    stubBackend({ graduated: true });
    renderPage();

    expect(
      await screen.findByRole("link", { name: "Take the alumni survey" }),
    ).toHaveAttribute("href", "/alumni-survey");
    expect(screen.getByText("Alumni")).toBeInTheDocument();
    expect(screen.getByText("Alumni profile")).toBeInTheDocument();
    expect(screen.getByText("Graduated")).toBeInTheDocument();
    expect(screen.getByText("Alumni survey")).toBeInTheDocument();
    // Same data as a student
    expect(screen.getByText("ID S123")).toBeInTheDocument();
    expect(screen.getByText("Career readiness")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Convert to alumni" }),
    ).not.toBeInTheDocument();
  });

  it("thanks an alum who already submitted the survey", async () => {
    stubBackend({ graduated: true, survey: SUBMITTED });
    renderPage();

    expect(
      await screen.findByText(
        "You submitted the survey on Nov 11, 2026. Thanks!",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Take the alumni survey" }),
    ).not.toBeInTheDocument();
  });

  it("shows a message if the survey can't be loaded", async () => {
    stubBackend({ graduated: true, survey: { status: 500, body: null } });
    renderPage();

    expect(
      await screen.findByText("Could not load your survey status."),
    ).toBeInTheDocument();
  });

  it("only enables Convert for a valid date", async () => {
    stubBackend();
    renderPage();
    const { input, submit } = await openConvert();

    expect(submit).toBeDisabled();
    fireEvent.change(input, { target: { value: "2999-01-01" } });
    expect(submit).toBeDisabled();
    fireEvent.change(input, { target: { value: "1899-12-31" } });
    expect(submit).toBeDisabled();
    fireEvent.change(input, { target: { value: "2026-05-09" } });
    expect(submit).toBeEnabled();
  });

  it("limits the date to today in Eastern time", async () => {
    // 2 AM UTC on Dec 2 is still Dec 1 in New York
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-02T02:00:00Z") });
    try {
      stubBackend();
      renderPage();
      const { input, submit } = await openConvert();

      expect(input).toHaveAttribute("max", "2026-12-01");
      fireEvent.change(input, { target: { value: "2026-12-02" } });
      expect(submit).toBeDisabled();
      fireEvent.change(input, { target: { value: "2026-12-01" } });
      expect(submit).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("converts and switches to the alumni view", async () => {
    stubBackend();
    renderPage();
    const { user, input, submit } = await openConvert();

    fireEvent.change(input, { target: { value: "2026-05-09" } });
    await user.click(submit);

    expect(await screen.findByText("Alumni profile")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    const calls = callsTo(CONVERT_URL);
    expect(calls).toHaveLength(1);
    const init = calls[0][1] as RequestInit;
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      graduation_date: "2026-05-09",
    });
    expect(init.headers).toMatchObject({ Authorization: "Bearer token" });
    expect(knownMe()?.role).toBe("alumni");
    expect(await screen.findByText("Take the alumni survey")).toBeInTheDocument();
  });

  it("still switches if the refetch after converting fails", async () => {
    stubBackend({ failAfterConvert: true });
    renderPage();
    const { user, input, submit } = await openConvert();

    fireEvent.change(input, { target: { value: "2026-05-09" } });
    await user.click(submit);

    expect(await screen.findByText("Alumni profile")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("sends nothing on Cancel", async () => {
    stubBackend();
    renderPage();
    const { user, dialog, input } = await openConvert();

    fireEvent.change(input, { target: { value: "2026-05-09" } });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(callsTo(CONVERT_URL)).toHaveLength(0);
    expect(screen.getByText("Student profile")).toBeInTheDocument();
  });

  it("shows an error in the modal and keeps it open", async () => {
    stubBackend({
      convert: {
        status: 400,
        body: { graduation_date: ["Graduation date cannot be in the future."] },
      },
    });
    renderPage();
    const { user, dialog, input, submit } = await openConvert();

    fireEvent.change(input, { target: { value: "2026-05-09" } });
    await user.click(submit);

    expect(
      await within(dialog).findByText(
        "Graduation date cannot be in the future.",
      ),
    ).toBeInTheDocument();
    expect(submit).toBeEnabled();
    expect(screen.getByText("Student profile")).toBeInTheDocument();
  });
});
