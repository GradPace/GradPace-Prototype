import { useEffect, useId, useState, type FormEvent } from "react";
import {
  getSettings,
  resetDemoData,
  updateSettings,
  type DemoDataResult,
  type SiteSettings,
} from "../../lib/api/admin";
import { Button, Card } from "./ui";

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong.";
}

export default function SettingsTab() {
  return (
    <div className="flex flex-col gap-6">
      <VerificationSetting />
      <DemoData />
    </div>
  );
}

// Site-wide switches (GET/PATCH /api/auth/admin/settings/). Each change saves
// straight away.
function VerificationSetting() {
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let stale = false;
    getSettings()
      .then((loaded) => !stale && setSettings(loaded))
      .catch((err) => !stale && setError(errorMessage(err)));
    return () => {
      stale = true;
    };
  }, []);

  async function setRequired(required: boolean) {
    if (
      !required &&
      !window.confirm(
        "Turn off email verification? Unverified users will be let straight in.",
      )
    ) {
      return;
    }
    setError(null);
    setSaving(true);
    try {
      setSettings(
        await updateSettings({ require_email_verification: required }),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (!settings) {
    return error ? (
      <p role="alert" className="text-sm text-pink">
        {error}
      </p>
    ) : (
      <p className="text-sm text-slate">Loading settings...</p>
    );
  }

  const required = settings.require_email_verification;
  return (
    <Card>
      <h2 className="text-base font-semibold text-ink">Settings</h2>

      <div className="mt-5 flex items-start justify-between gap-6">
        <div>
          <p id="require-verification" className="text-sm font-medium text-ink">
            Require email verification
          </p>
          <p className="mt-1 max-w-xl text-sm text-slate">
            New users must confirm their email before reaching their profile.
            Turning this off lets unverified users straight in. It doesn&apos;t
            change anyone&apos;s verified status.
          </p>
          {/* Only once someone has changed it: the row is created on first
              read, so updated_at alone doesn't mean anyone chose this. */}
          {settings.updated_by && (
            <p className="mt-2 text-xs text-slate">
              Last changed by {settings.updated_by} on{" "}
              {new Date(settings.updated_at).toLocaleString()}
            </p>
          )}
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={required}
          aria-labelledby="require-verification"
          disabled={saving}
          onClick={() => setRequired(!required)}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            required ? "bg-blue" : "bg-line"
          }`}
        >
          <span
            className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
              required ? "translate-x-5" : "translate-x-0.5"
            }`}
          />
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-4 text-sm text-pink">
          {error}
        </p>
      )}
    </Card>
  );
}

// The class demo's accounts (POST /api/auth/admin/demo-data/): creates them,
// or puts them back after a rehearsal, without anyone needing the server.
function DemoData() {
  const inputId = useId();
  const [password, setPassword] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DemoDataResult | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!password || sending) return;
    if (
      !window.confirm(
        "Reset the demo data? Every demo account goes back to its starting point and anything done in a rehearsal is lost.",
      )
    ) {
      return;
    }
    setSending(true);
    setError(null);
    setResult(null);
    try {
      setResult(await resetDemoData(password));
      setPassword("");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <Card>
      <h2 className="text-base font-semibold text-ink">Demo data</h2>
      <p className="mt-2 max-w-xl text-sm text-slate">
        Creates and/or resets the demo accounts: five demo students and twelve
        demo alumni with survey responses, all at @example.com addresses. The
        demo students get the password below, and non demo-affiliated accounts
        won&apos;t be affected.
      </p>

      <form onSubmit={handleSubmit} noValidate className="mt-5 max-w-sm">
        <label htmlFor={inputId} className="block text-sm font-medium text-ink">
          Password for the demo students
        </label>
        <input
          id={inputId}
          type="password"
          autoComplete="new-password"
          value={password}
          disabled={sending}
          onChange={(event) => setPassword(event.target.value)}
          className="mt-2 w-full rounded-md border border-line bg-transparent px-3 py-2 text-sm text-ink outline-none focus:border-blue"
        />
        <p className="mt-1 text-xs text-slate">
          Follows the same rules as a signup password.
        </p>
        <Button
          type="submit"
          variant="primary"
          disabled={!password || sending}
          className="mt-4"
        >
          {sending ? "Resetting..." : "Reset demo data"}
        </Button>
      </form>

      {error && (
        <p role="alert" className="mt-4 text-sm text-pink">
          {error}
        </p>
      )}

      {result && (
        <div role="status" className="mt-5 text-sm text-ink">
          <p className="font-medium">Demo data is ready.</p>
          <ul className="mt-2 flex flex-col gap-1 text-slate">
            {result.students.map((student) => (
              <li key={student.email}>
                {student.email}: readiness {Math.round(student.readiness_score)}
              </li>
            ))}
            <li>{result.story_student}: no profile yet</li>
            <li>
              {result.alumni} demo alumni, helpfulness average{" "}
              {result.alumni_helpfulness_average.toFixed(2)}
            </li>
          </ul>
        </div>
      )}
    </Card>
  );
}
