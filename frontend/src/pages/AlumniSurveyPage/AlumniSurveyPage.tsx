import Navbar from "../../components/Navbar/Navbar";

// Placeholder - the form comes next.
export default function AlumniSurveyPage() {
  return (
    <div className="min-h-screen bg-canvas font-sans text-ink">
      <Navbar />

      <main className="mx-auto max-w-6xl px-8 pt-2 pb-12">
        <h1 className="text-3xl font-semibold text-ink">Alumni survey</h1>
        <p className="mt-4 text-sm text-slate">The survey is coming soon.</p>
      </main>
    </div>
  );
}
