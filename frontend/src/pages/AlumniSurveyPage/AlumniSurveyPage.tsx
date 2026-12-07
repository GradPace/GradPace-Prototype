import {
  useEffect,
  useId,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import Navbar from "../../components/Navbar/Navbar";
import { ApiError } from "../../lib/api/api";
import {
  getMySurvey,
  getSkillCatalog,
  INDUSTRIES,
  MAX_FEEDBACK_CHARS,
  MAX_JOB_TITLE_CHARS,
  MAX_SKILLS,
  MAX_SUGGESTED_SKILL_CHARS,
  submitSurvey,
  type CatalogSkill,
  type SurveyAnswers,
  type SurveyResponse,
} from "../../lib/api/survey";

type State =
  | { kind: "loading" }
  | { kind: "form" }
  | { kind: "submitted"; survey: SurveyResponse }
  | { kind: "not-alumni" }
  | { kind: "error" };

// The form before it's complete: a rating is null until picked.
type Answers = Omit<
  SurveyAnswers,
  "preparedness_rating" | "platform_helpfulness_rating"
> & {
  preparedness_rating: number | null;
  platform_helpfulness_rating: number | null;
};

type Field = keyof SurveyAnswers;
type Errors = Partial<Record<Field, string>>;

const EMPTY_ANSWERS: Answers = {
  current_job_title: "",
  industry: "",
  top_skills: [],
  preparedness_rating: null,
  platform_helpfulness_rating: null,
  suggested_skills: [],
  platform_feedback: "",
};

const FIELD_CLASS =
  "w-full rounded-md border border-line bg-transparent px-4 py-3 text-base text-ink outline-none focus:border-blue disabled:opacity-60";
const LABEL_CLASS = "block text-sm font-medium text-ink";
const LINK_CLASS = "text-sm font-medium text-blue hover:underline";

const MAX_MATCHES = 8;
const ALREADY_SUBMITTED = "Survey already submitted.";
const CHECK_ANSWERS = "Please fix the answers marked above.";
const SUBMIT_FAILED = "Could not submit the survey. Please try again.";

export default function AlumniSurveyPage() {
  const navigate = useNavigate();
  const [state, setState] = useState<State>({ kind: "loading" });
  // Going up by one loads the page again
  const [loadCount, setLoadCount] = useState(0);

  useEffect(() => {
    let stale = false;
    getMySurvey()
      .then((survey) => !stale && setState({ kind: "submitted", survey }))
      .catch((err) => {
        if (stale) return;
        const status = err instanceof ApiError ? err.status : null;
        if (status === 401) navigate("/login", { replace: true });
        else if (status === 403) setState({ kind: "not-alumni" });
        else if (status === 404) setState({ kind: "form" });
        else setState({ kind: "error" });
      });
    return () => {
      stale = true;
    };
  }, [navigate, loadCount]);

  function reload() {
    setState({ kind: "loading" });
    setLoadCount((count) => count + 1);
  }

  return (
    <div className="min-h-screen bg-canvas font-sans text-ink">
      <Navbar />

      <main className="mx-auto max-w-3xl px-8 pt-2 pb-12">
        <h1 className="text-3xl font-semibold text-ink">Alumni survey</h1>
        <div className="mt-6">
          {state.kind === "loading" && (
            <p className="text-sm text-slate">Loading...</p>
          )}
          {state.kind === "error" && (
            <p role="alert" className="text-sm text-pink">
              Could not load the survey. Please try again later.
            </p>
          )}
          {state.kind === "not-alumni" && (
            <Card>
              <p className="text-sm text-slate">
                The alumni survey is only for alumni accounts.
              </p>
              <Link to="/profile" className={`mt-4 inline-block ${LINK_CLASS}`}>
                Go to your profile
              </Link>
            </Card>
          )}
          {state.kind === "submitted" && <ThankYou survey={state.survey} />}
          {state.kind === "form" && (
            <SurveyForm
              onSubmitted={(survey) => setState({ kind: "submitted", survey })}
              onAlreadySubmitted={reload}
              onNotAlumni={() => setState({ kind: "not-alumni" })}
              onLoggedOut={() => navigate("/login", { replace: true })}
            />
          )}
        </div>
      </main>
    </div>
  );
}

function ThankYou({ survey }: { survey: SurveyResponse }) {
  const submitted = new Date(survey.submitted_at).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const industry =
    INDUSTRIES.find((item) => item.code === survey.industry)?.label ??
    survey.industry;

  return (
    <Card>
      <h2 className="text-lg font-semibold text-ink">
        Thanks for taking the survey!
      </h2>
      <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
        <Detail label="Submitted" value={submitted} />
        <Detail label="Job title" value={survey.current_job_title} />
        <Detail label="Industry" value={industry} />
        <Detail
          label="Felt prepared"
          value={`${survey.preparedness_rating} out of 5`}
        />
        <Detail
          label="GradPace helped"
          value={`${survey.platform_helpfulness_rating} out of 5`}
        />
      </dl>
      <Link to="/profile" className={`mt-6 inline-block ${LINK_CLASS}`}>
        Back to your profile
      </Link>
    </Card>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-slate">{label}</dt>
      <dd className="mt-1 break-words text-ink">{value}</dd>
    </div>
  );
}

// An error for each question that isn't answered. `draft` is a suggested
// skill typed but not added yet.
function findMissing(answers: Answers, draft: string): Errors {
  const errors: Errors = {};
  if (!answers.current_job_title.trim()) {
    errors.current_job_title = "Enter your current job title.";
  }
  if (!answers.industry) errors.industry = "Select an industry.";
  if (answers.top_skills.length === 0) {
    errors.top_skills = "Pick at least one skill.";
  }
  if (answers.preparedness_rating === null) {
    errors.preparedness_rating = "Pick a rating.";
  }
  if (answers.platform_helpfulness_rating === null) {
    errors.platform_helpfulness_rating = "Pick a rating.";
  }
  if (draft.trim()) {
    errors.suggested_skills = "Add this skill or clear the box.";
  } else if (answers.suggested_skills.length === 0) {
    errors.suggested_skills = "Add at least one skill.";
  }
  if (!answers.platform_feedback.trim()) {
    errors.platform_feedback = "Enter your feedback.";
  }
  return errors;
}

// Every message in a DRF error. One bad list item comes back nested:
// {"suggested_skills": {"0": ["msg"]}}
function messagesIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object") {
    return Object.values(value).flatMap(messagesIn);
  }
  return [];
}

function fieldErrorsIn(data: unknown): Errors {
  const errors: Errors = {};
  if (!data || typeof data !== "object") return errors;
  for (const [key, value] of Object.entries(data)) {
    const message = messagesIn(value).join(" ");
    if (key in EMPTY_ANSWERS && message) errors[key as Field] = message;
  }
  return errors;
}

function SurveyForm({
  onSubmitted,
  onAlreadySubmitted,
  onNotAlumni,
  onLoggedOut,
}: {
  onSubmitted: (survey: SurveyResponse) => void;
  onAlreadySubmitted: () => void;
  onNotAlumni: () => void;
  onLoggedOut: () => void;
}) {
  const id = useId();
  const [answers, setAnswers] = useState<Answers>(EMPTY_ANSWERS);
  const [draft, setDraft] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  function setFieldError(field: Field, message: string | undefined) {
    setErrors((old) => ({ ...old, [field]: message }));
  }

  // Changing an answer clears its error
  function change<F extends Field>(field: F, value: Answers[F]) {
    setAnswers((old) => ({ ...old, [field]: value }));
    setFieldError(field, undefined);
    setFormError(null);
  }

  function handleFailure(err: unknown) {
    if (!(err instanceof ApiError)) {
      setFormError(SUBMIT_FAILED);
      return;
    }
    const detail = (err.data as { detail?: unknown } | null)?.detail;
    const fieldErrors = err.status === 400 ? fieldErrorsIn(err.data) : {};
    if (err.status === 401) onLoggedOut();
    else if (err.status === 403) onNotAlumni();
    else if (err.status === 400 && detail === ALREADY_SUBMITTED) {
      onAlreadySubmitted();
    } else if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      setFormError(CHECK_ANSWERS);
    } else {
      setFormError(SUBMIT_FAILED);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;

    const missing = findMissing(answers, draft);
    setErrors(missing);
    const { preparedness_rating, platform_helpfulness_rating } = answers;
    if (
      Object.keys(missing).length > 0 ||
      preparedness_rating === null ||
      platform_helpfulness_rating === null
    ) {
      setFormError(CHECK_ANSWERS);
      return;
    }

    setFormError(null);
    setSending(true);
    try {
      const survey = await submitSurvey({
        ...answers,
        preparedness_rating,
        platform_helpfulness_rating,
        current_job_title: answers.current_job_title.trim(),
        platform_feedback: answers.platform_feedback.trim(),
      });
      onSubmitted(survey);
    } catch (err) {
      setSending(false);
      handleFailure(err);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <p className="text-sm text-slate">
        Every question is required. Your answers are anonymous on the results
        dashboard, and you can only submit once.
      </p>

      <Card className="mt-6">
        {/* Locks every question while sending */}
        <fieldset disabled={sending} className="flex flex-col gap-8">
          <div>
            <label htmlFor={`${id}-title`} className={LABEL_CLASS}>
              What is your current job title?
            </label>
            <input
              id={`${id}-title`}
              type="text"
              maxLength={MAX_JOB_TITLE_CHARS}
              value={answers.current_job_title}
              onChange={(e) => change("current_job_title", e.target.value)}
              className={`mt-2 ${FIELD_CLASS}`}
              {...errorProps(`${id}-title-error`, errors.current_job_title)}
            />
            <FieldError
              id={`${id}-title-error`}
              message={errors.current_job_title}
            />
          </div>

          <div>
            <label htmlFor={`${id}-industry`} className={LABEL_CLASS}>
              What industry do you work in?
            </label>
            <select
              id={`${id}-industry`}
              value={answers.industry}
              onChange={(e) => change("industry", e.target.value)}
              className={`mt-2 ${FIELD_CLASS} [color-scheme:dark] [&>option]:bg-surface`}
              {...errorProps(`${id}-industry-error`, errors.industry)}
            >
              <option value="">Select an industry</option>
              {INDUSTRIES.map((industry) => (
                <option key={industry.code} value={industry.code}>
                  {industry.label}
                </option>
              ))}
            </select>
            <FieldError
              id={`${id}-industry-error`}
              message={errors.industry}
            />
          </div>

          <TopSkillsField
            picked={answers.top_skills}
            error={errors.top_skills}
            onChange={(names) => change("top_skills", names)}
          />

          <RatingField
            legend="How prepared did you feel for your first job?"
            hint="1 = Not prepared, 5 = Very prepared"
            value={answers.preparedness_rating}
            error={errors.preparedness_rating}
            onChange={(value) => change("preparedness_rating", value)}
          />

          <RatingField
            legend="How much did GradPace help you get there?"
            hint="1 = Not at all, 5 = A lot"
            value={answers.platform_helpfulness_rating}
            error={errors.platform_helpfulness_rating}
            onChange={(value) => change("platform_helpfulness_rating", value)}
          />

          <SuggestedSkillsField
            skills={answers.suggested_skills}
            draft={draft}
            error={errors.suggested_skills}
            onDraftChange={(text) => {
              setDraft(text);
              setFieldError("suggested_skills", undefined);
              setFormError(null);
            }}
            onChange={(skills) => change("suggested_skills", skills)}
            onError={(message) => setFieldError("suggested_skills", message)}
          />

          <div>
            <label htmlFor={`${id}-feedback`} className={LABEL_CLASS}>
              How was your experience with GradPace, and what should we
              improve?
            </label>
            <textarea
              id={`${id}-feedback`}
              rows={5}
              maxLength={MAX_FEEDBACK_CHARS}
              value={answers.platform_feedback}
              onChange={(e) => change("platform_feedback", e.target.value)}
              className={`mt-2 ${FIELD_CLASS}`}
              {...errorProps(`${id}-feedback-error`, errors.platform_feedback)}
            />
            <p className="text-right text-xs text-slate">
              {answers.platform_feedback.length} / {MAX_FEEDBACK_CHARS}
            </p>
            <FieldError
              id={`${id}-feedback-error`}
              message={errors.platform_feedback}
            />
          </div>
        </fieldset>
      </Card>

      {formError && (
        <p role="alert" className="mt-6 text-sm text-pink">
          {formError}
        </p>
      )}
      <button
        type="submit"
        disabled={sending}
        className="mt-6 rounded-md bg-blue px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue/90 disabled:opacity-50"
      >
        {sending ? "Submitting..." : "Submit survey"}
      </button>
    </form>
  );
}

// Search the catalog by label; the names are what gets saved.
function TopSkillsField({
  picked,
  error,
  onChange,
}: {
  picked: string[];
  error: string | undefined;
  onChange: (names: string[]) => void;
}) {
  const id = useId();
  const [catalog, setCatalog] = useState<CatalogSkill[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");

  useEffect(() => {
    let stale = false;
    getSkillCatalog()
      .then((skills) => !stale && setCatalog(skills))
      .catch(() => !stale && setFailed(true));
    return () => {
      stale = true;
    };
  }, []);

  const full = picked.length >= MAX_SKILLS;
  const query = search.trim().toLowerCase();
  const matches =
    query && !full
      ? (catalog ?? [])
          .filter(
            (skill) =>
              skill.label.toLowerCase().includes(query) &&
              !picked.includes(skill.name),
          )
          .slice(0, MAX_MATCHES)
      : [];

  function add(name: string) {
    onChange([...picked, name]);
    setSearch("");
  }

  return (
    <div>
      <label htmlFor={id} className={LABEL_CLASS}>
        Which skills do you use most in your job?
      </label>
      <p id={`${id}-hint`} className="mt-1 text-xs text-slate">
        Search and pick up to {MAX_SKILLS}.
      </p>
      {failed && (
        <p role="alert" className="mt-2 text-sm text-pink">
          Could not load the skills. Please reload the page.
        </p>
      )}
      {!failed && !catalog && (
        <p className="mt-2 text-sm text-slate">Loading skills...</p>
      )}
      {catalog && (
        <>
          <input
            id={id}
            type="text"
            autoComplete="off"
            value={search}
            disabled={full}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              // Enter here must not submit the form
              if (e.key === "Enter") e.preventDefault();
            }}
            className={`mt-2 ${FIELD_CLASS}`}
            {...errorProps(`${id}-error`, error, `${id}-hint`)}
          />
          {matches.length > 0 && (
            <ul
              aria-label="Matching skills"
              className="mt-1 rounded-md border border-line bg-surface py-1"
            >
              {matches.map((skill) => (
                <li key={skill.name}>
                  <button
                    type="button"
                    onClick={() => add(skill.name)}
                    className="w-full px-4 py-2 text-left text-sm text-ink hover:bg-canvas"
                  >
                    {skill.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {query && !full && matches.length === 0 && (
            <p className="mt-2 text-sm text-slate">No matching skills.</p>
          )}
        </>
      )}
      <Chips
        items={picked.map((name) => ({
          key: name,
          label: catalog?.find((skill) => skill.name === name)?.label ?? name,
        }))}
        onRemove={(name) => onChange(picked.filter((item) => item !== name))}
      />
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

function RatingField({
  legend,
  hint,
  value,
  error,
  onChange,
}: {
  legend: string;
  hint: string;
  value: number | null;
  error: string | undefined;
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <fieldset {...errorProps(`${id}-error`, error, `${id}-hint`)}>
      <legend className={LABEL_CLASS}>{legend}</legend>
      <div className="mt-2 flex gap-2">
        {[1, 2, 3, 4, 5].map((rating) => (
          <label key={rating} className="relative cursor-pointer">
            <input
              type="radio"
              name={id}
              value={rating}
              checked={value === rating}
              onChange={() => onChange(rating)}
              className="peer sr-only"
            />
            <span className="flex h-11 w-11 items-center justify-center rounded-md border border-line text-sm text-ink transition-colors peer-checked:border-blue peer-checked:bg-blue peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-ink hover:border-slate">
              {rating}
            </span>
          </label>
        ))}
      </div>
      <p id={`${id}-hint`} className="mt-2 text-xs text-slate">
        {hint}
      </p>
      <FieldError id={`${id}-error`} message={error} />
    </fieldset>
  );
}

function SuggestedSkillsField({
  skills,
  draft,
  error,
  onDraftChange,
  onChange,
  onError,
}: {
  skills: string[];
  draft: string;
  error: string | undefined;
  onDraftChange: (text: string) => void;
  onChange: (skills: string[]) => void;
  onError: (message: string) => void;
}) {
  const id = useId();
  const full = skills.length >= MAX_SKILLS;

  function add() {
    const skill = draft.trim();
    if (!skill || full) return;
    if (skills.some((item) => item.toLowerCase() === skill.toLowerCase())) {
      onError("You already added that skill.");
      return;
    }
    onChange([...skills, skill]);
    onDraftChange("");
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key !== "Enter") return;
    // Enter adds the skill instead of submitting the form
    event.preventDefault();
    add();
  }

  return (
    <div>
      <label htmlFor={id} className={LABEL_CLASS}>
        Which newer skills should students focus on?
      </label>
      <p id={`${id}-hint`} className="mt-1 text-xs text-slate">
        Add up to {MAX_SKILLS}.
      </p>
      <div className="mt-2 flex gap-2">
        <input
          id={id}
          type="text"
          autoComplete="off"
          maxLength={MAX_SUGGESTED_SKILL_CHARS}
          value={draft}
          disabled={full}
          onChange={(e) => onDraftChange(e.target.value)}
          onKeyDown={handleKeyDown}
          className={`min-w-0 flex-1 ${FIELD_CLASS}`}
          {...errorProps(`${id}-error`, error, `${id}-hint`)}
        />
        <button
          type="button"
          onClick={add}
          disabled={full}
          className="rounded-md border border-line px-4 text-sm font-medium text-ink hover:border-slate disabled:opacity-50"
        >
          Add
        </button>
      </div>
      <Chips
        items={skills.map((skill) => ({ key: skill, label: skill }))}
        onRemove={(skill) => onChange(skills.filter((item) => item !== skill))}
      />
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

/* Building blocks */

function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-line bg-surface p-6 ${className}`}
    >
      {children}
    </div>
  );
}

function Chips({
  items,
  onRemove,
}: {
  items: { key: string; label: string }[];
  onRemove: (key: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-2">
      {items.map((item) => (
        <li
          key={item.key}
          className="flex max-w-full items-center gap-2 rounded-full bg-line px-3 py-1 text-sm text-ink"
        >
          <span className="min-w-0 break-words">{item.label}</span>
          <button
            type="button"
            aria-label={`Remove ${item.label}`}
            onClick={() => onRemove(item.key)}
            className="text-slate hover:text-pink"
          >
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}

// Ties a field to its error (and hint) for screen readers.
function errorProps(
  errorId: string,
  error: string | undefined,
  hintId?: string,
) {
  const ids = [hintId, error ? errorId : undefined].filter(Boolean).join(" ");
  return {
    "aria-invalid": error ? true : undefined,
    "aria-describedby": ids || undefined,
  };
}

function FieldError({
  id,
  message,
}: {
  id: string;
  message: string | undefined;
}) {
  if (!message) return null;
  return (
    <p id={id} className="mt-2 text-sm text-pink">
      {message}
    </p>
  );
}
