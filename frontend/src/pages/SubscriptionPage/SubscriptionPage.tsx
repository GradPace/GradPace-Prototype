import Navbar from "../../components/Navbar/Navbar";

export default function SubscriptionPage() {
  function handleSubscribe(plan: "student" | "alumni") {
    // Placeholder for future payment/checkout integration
    alert(`Selected the ${plan === "student" ? "Student" : "Alumni"} plan!`);
  }

  return (
    <div className="min-h-screen bg-canvas text-slate">
      {/* Keeps the exact same header/navbar */}
      <Navbar />

      <main className="mx-auto max-w-4xl px-8 py-12">
        {/* Page Header */}
        <div className="mb-8">
          <h1 className="text-3xl font-semibold text-blue">Subscription Plans</h1>
          <p className="mt-2 text-sm text-blue/70">
            Choose the GradPace membership tier that fits your current stage.
          </p>
        </div>

        {/* Simple How-to-Pay & Rates Info Block */}
        <div className="mb-10 rounded-lg border border-line bg-white/60 p-6">
          <h2 className="text-base font-medium text-blue">How Billing Works</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate">
            All subscriptions are billed monthly via credit or debit card. You can
            upgrade, downgrade, or cancel your plan at any time from your account
            settings with no cancellation fees. Student pricing requires a valid{" "}
            <span className="font-medium text-blue">.edu</span> email address.
          </p>
        </div>

        {/* Two Simple Plan Cards: Student & Alumni */}
        <div className="grid gap-6 md:grid-cols-2">
          {/* Student Plan */}
          <div className="flex flex-col justify-between rounded-lg border border-line bg-white p-6">
            <div>
              <span className="inline-block rounded bg-blue/10 px-2.5 py-1 text-xs font-medium text-blue">
                Current Students
              </span>
              <h3 className="mt-4 text-xl font-semibold text-blue">
                Student Subscription
              </h3>
              <p className="mt-2 text-3xl font-bold text-blue">
                $9.99 <span className="text-sm font-normal text-blue/70">/ month</span>
              </p>
              <p className="mt-3 text-sm text-slate">
                Full access to degree planning, course pacing tools, and campus
                event tracking while enrolled.
              </p>
            </div>

            <button
              type="button"
              onClick={() => handleSubscribe("student")}
              className="mt-6 w-full rounded-md bg-blue px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue/90"
            >
              Start Student Subscription
            </button>
          </div>

          {/* Alumni Plan */}
          <div className="flex flex-col justify-between rounded-lg border border-line bg-white p-6">
            <div>
              <span className="inline-block rounded bg-blue/10 px-2.5 py-1 text-xs font-medium text-blue">
                Graduates
              </span>
              <h3 className="mt-4 text-xl font-semibold text-blue">
                Alumni Subscription
              </h3>
              <p className="mt-2 text-3xl font-bold text-blue">
                $14.99 <span className="text-sm font-normal text-blue/70">/ month</span>
              </p>
              <p className="mt-3 text-sm text-slate">
                Continued access to career resources, alumni networking events,
                and post-grad milestone tracking.
              </p>
            </div>

            <button
              type="button"
              onClick={() => handleSubscribe("alumni")}
              className="mt-6 w-full rounded-md bg-blue px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue/90"
            >
              Start Alumni Subscription
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
