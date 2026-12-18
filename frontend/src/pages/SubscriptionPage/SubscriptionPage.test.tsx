import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import SubscriptionPage, {
  ACTIVATION_POLL_MS,
  ACTIVATION_POLL_TRIES,
} from "./SubscriptionPage";
import { redirectTo } from "../../lib/redirect";

const navigateMock = vi.fn();

vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock("../../lib/redirect", () => ({ redirectTo: vi.fn() }));

// Midnight Eastern on Jan 1 - how the backend sends billing dates.
const JAN_1 = "2027-01-01T05:00:00Z";

const NOT_SUBSCRIBED = {
  status: "none",
  active: false,
  current_period_end: null,
  cancel_at_period_end: false,
  has_billing_account: false,
  current_term: "Fall",
  next_billing_date: JAN_1,
  price_cents: 3000,
  currency: "usd",
};

const ACTIVE = {
  ...NOT_SUBSCRIBED,
  status: "active",
  active: true,
  current_period_end: JAN_1,
  has_billing_account: true,
};

const PAYMENT = {
  id: "p1",
  amount_cents: 464,
  currency: "usd",
  status: "paid",
  period_start: "2026-12-03T20:00:00Z",
  period_end: JAN_1,
  hosted_invoice_url: "https://invoice.stripe.com/i/test",
  created_at: "2026-12-03T20:00:05Z",
};

type Reply = { status: number; body: unknown };

// Answers each API request. `subscription` may be a list: one reply per
// GET, the last one repeating.
function stubApi(
  routes: {
    subscription?: Reply | Reply[];
    payments?: Reply;
    checkout?: Reply;
    portal?: Reply;
  } = {},
) {
  const subscriptionReplies = [
    routes.subscription ?? { status: 200, body: NOT_SUBSCRIBED },
  ].flat();
  let subscriptionCalls = 0;

  const fetchMock = vi.fn().mockImplementation(async (url: string) => {
    let reply: Reply;
    if (url.includes("/api/billing/subscription/")) {
      reply =
        subscriptionReplies[
          Math.min(subscriptionCalls++, subscriptionReplies.length - 1)
        ];
    } else if (url.includes("/api/billing/payments/")) {
      reply = routes.payments ?? {
        status: 200,
        body: { count: 0, next: null, previous: null, results: [] },
      };
    } else if (url.includes("/api/billing/checkout/")) {
      reply = routes.checkout ?? {
        status: 200,
        body: { url: "https://checkout.stripe.com/c/pay/cs_test" },
      };
    } else if (url.includes("/api/billing/portal/")) {
      reply = routes.portal ?? {
        status: 200,
        body: { url: "https://billing.stripe.com/p/session/test" },
      };
    } else {
      reply = { status: 404, body: null };
    }
    return {
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      json: () => Promise.resolve(reply.body),
      text: () => Promise.resolve(JSON.stringify(reply.body)),
    };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderPage(path = "/subscription") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SubscriptionPage />
    </MemoryRouter>,
  );
}

function calledWith(fetchMock: ReturnType<typeof stubApi>, path: string) {
  return fetchMock.mock.calls.find(([url]) => String(url).includes(path));
}

describe("SubscriptionPage", () => {
  beforeEach(() => {
    navigateMock.mockClear();
    vi.mocked(redirectTo).mockClear();
    localStorage.clear();
    localStorage.setItem("access", "my-token");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  describe("not subscribed", () => {
    it("shows the one $30-per-semester plan", async () => {
      stubApi();
      renderPage();

      expect(
        await screen.findByRole("heading", { name: "GradPace Membership" }),
      ).toBeInTheDocument();
      expect(screen.getAllByText(/\$30/).length).toBeGreaterThan(0);
      expect(screen.getByText("/ semester")).toBeInTheDocument();
      expect(screen.getByText("January 1, 2027")).toBeInTheDocument();
      expect(screen.getByText(/Test mode:/)).toBeInTheDocument();
      // Carlycia's placeholder plans and claims are gone.
      expect(screen.queryByText(/9\.99|14\.99|\.edu|monthly/)).not.toBeInTheDocument();
    });

    it("sends the user to Stripe's checkout page", async () => {
      const fetchMock = stubApi();
      renderPage();

      await userEvent.click(
        await screen.findByRole("button", { name: "Subscribe" }),
      );

      const [, init] = calledWith(fetchMock, "/api/billing/checkout/")!;
      expect(init.method).toBe("POST");
      expect(init.headers.Authorization).toBe("Bearer my-token");
      expect(redirectTo).toHaveBeenCalledWith(
        "https://checkout.stripe.com/c/pay/cs_test",
      );
    });

    it("says so when billing isn't set up on the server", async () => {
      stubApi({ checkout: { status: 503, body: { detail: "Billing is not configured." } } });
      renderPage();

      await userEvent.click(
        await screen.findByRole("button", { name: "Subscribe" }),
      );

      expect(
        await screen.findByText(/Subscriptions aren't available right now/),
      ).toBeInTheDocument();
      expect(redirectTo).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Subscribe" })).toBeEnabled();
    });

    it("says the user wasn't charged after canceling checkout", async () => {
      stubApi();
      renderPage("/subscription?checkout=cancel");

      expect(
        await screen.findByText("Checkout canceled. You weren't charged."),
      ).toBeInTheDocument();
    });
  });

  describe("subscribed", () => {
    it("shows the renewal date and opens Stripe's billing page", async () => {
      const fetchMock = stubApi({ subscription: { status: 200, body: ACTIVE } });
      renderPage();

      expect(
        await screen.findByText("Renews on January 1, 2027 for $30."),
      ).toBeInTheDocument();
      expect(screen.getByText("Active")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Subscribe" })).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Manage billing" }));

      expect(calledWith(fetchMock, "/api/billing/portal/")![1].method).toBe("POST");
      expect(redirectTo).toHaveBeenCalledWith(
        "https://billing.stripe.com/p/session/test",
      );
    });

    it("says when a canceled membership ends", async () => {
      stubApi({
        subscription: {
          status: 200,
          body: { ...ACTIVE, cancel_at_period_end: true },
        },
      });
      renderPage();

      expect(
        await screen.findByText(
          "Your membership ends on January 1, 2027. It won't renew.",
        ),
      ).toBeInTheDocument();
    });

    it("asks for a new card when a renewal failed, without offering a second subscription", async () => {
      stubApi({
        subscription: {
          status: 200,
          body: { ...ACTIVE, status: "past_due", active: false },
        },
      });
      renderPage();

      expect(
        await screen.findByText(/Your last payment didn't go through/),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Manage billing" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Subscribe" })).not.toBeInTheDocument();
    });

    it("lists past payments", async () => {
      stubApi({
        subscription: { status: 200, body: ACTIVE },
        payments: {
          status: 200,
          body: { count: 1, next: null, previous: null, results: [PAYMENT] },
        },
      });
      renderPage();

      expect(await screen.findByText("$4.64")).toBeInTheDocument();
      expect(screen.getByText("Paid")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "View" })).toHaveAttribute(
        "href",
        PAYMENT.hosted_invoice_url,
      );
    });
  });

  describe("back from a successful checkout", () => {
    it("waits for the payment to go through, then shows the membership", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      stubApi({
        subscription: [
          { status: 200, body: NOT_SUBSCRIBED },
          { status: 200, body: ACTIVE },
        ],
      });
      renderPage("/subscription?checkout=success");

      expect(
        await screen.findByText("Payment received. Activating your membership..."),
      ).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Subscribe" })).not.toBeInTheDocument();

      await vi.advanceTimersByTimeAsync(ACTIVATION_POLL_MS);

      expect(
        await screen.findByText("Renews on January 1, 2027 for $30."),
      ).toBeInTheDocument();
    });

    it("stops checking after a while, without offering to pay again", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const fetchMock = stubApi();
      renderPage("/subscription?checkout=success");

      await screen.findByText("Payment received. Activating your membership...");
      for (let i = 1; i < ACTIVATION_POLL_TRIES; i++) {
        await vi.advanceTimersByTimeAsync(ACTIVATION_POLL_MS);
      }

      expect(
        await screen.findByText(/still being processed/),
      ).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Subscribe" })).not.toBeInTheDocument();
      const checks = fetchMock.mock.calls.filter(([url]) =>
        String(url).includes("/api/billing/subscription/"),
      );
      expect(checks).toHaveLength(ACTIVATION_POLL_TRIES);
    });
  });

  it("sends a logged-out user to the login page", async () => {
    stubApi({ subscription: { status: 401, body: { detail: "Not logged in." } } });
    renderPage();

    await vi.waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith("/login", { replace: true }),
    );
  });
});
