import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import { ApiError, apiRequest, getErrorMessage } from "../api/client";

type PublicProgram = {
  businessName: string;
  businessLogo: string;
  storeTheme: string;
  name: string;
  description: string;
  rewardSummary: string;
  triggerSummary: string;
};

type JoinForm = {
  fullName: string;
  phone: string;
  email: string;
  address: string;
  birthday: string;
};

type JoinSuccess = { name: string; loyaltyCode: string };

const emptyForm: JoinForm = {
  fullName: "",
  phone: "",
  email: "",
  address: "",
  birthday: "",
};

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};

const text = (value: unknown) => (typeof value === "string" ? value : "");

const apiMessage = (error: unknown, fallback: string) =>
  error instanceof ApiError ? error.message : getErrorMessage(error, fallback);

export default function LoyaltyJoin() {
  const { token = "" } = useParams();
  const [program, setProgram] = useState<PublicProgram | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState<JoinForm>(emptyForm);
  const [success, setSuccess] = useState<JoinSuccess | null>(null);
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    setProgram(null);

    apiRequest<unknown>(`/loyalty/join/${token}/`, { signal: controller.signal })
      .then((response) => {
        const data = asRecord(asRecord(response).data ?? response);
        const name = text(data.name);
        if (!name) throw new Error("This program isn’t available.");
        setProgram({
          businessName: text(data.business_name),
          businessLogo: text(data.business_logo),
          storeTheme: text(data.store_theme),
          name,
          description: text(data.description),
          rewardSummary: text(data.reward_summary),
          triggerSummary: text(data.trigger_summary),
        });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(apiMessage(error, "Could not load this program."));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [token]);

  const setField =
    (field: keyof JoinForm) => (event: ChangeEvent<HTMLInputElement>) => {
      setForm((current) => ({ ...current, [field]: event.target.value }));
      setSubmitError("");
    };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fullName = form.fullName.trim();
    const phone = form.phone.trim();
    if (!fullName) return setSubmitError("Please enter your full name.");
    if (!phone) return setSubmitError("Please enter your phone number.");

    const [firstName, ...lastParts] = fullName.split(/\s+/);
    setSubmitting(true);
    setSubmitError("");
    try {
      const response = await apiRequest<unknown>(`/loyalty/join/${token}/`, {
        method: "POST",
        body: {
          first_name: firstName,
          last_name: lastParts.join(" ") || firstName,
          phone,
          email: form.email.trim() || undefined,
          birthday: form.birthday || null,
          address: form.address.trim() || undefined,
        },
      });
      const data = asRecord(asRecord(response).data ?? response);
      const enrollment = asRecord(data.enrollment);
      setSuccess({
        name: firstName,
        loyaltyCode: text(data.loyalty_code) || text(enrollment.loyalty_code),
      });
    } catch (error) {
      setSubmitError(apiMessage(error, "Could not join. Please try again."));
    } finally {
      setSubmitting(false);
    }
  };

  const themeColor =
    /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(program?.storeTheme ?? "")
      ? program?.storeTheme
      : "#D7FF45";
  const programDescription =
    program?.description ||
    [program?.triggerSummary, program?.rewardSummary].filter(Boolean).join(" · ");

  return (
    <main className="min-h-screen bg-[#F6F6F2] px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-md">
        <p className="mb-6 text-center text-xs font-black uppercase tracking-[.16em] text-black/50">
          Syncgo Loyalty
        </p>

        {loading ? (
          <div className="animate-pulse space-y-3">
            <div className="h-48 rounded-3xl bg-black/10" />
            <div className="h-72 rounded-3xl bg-white" />
          </div>
        ) : !program ? (
          <section className="rounded-3xl border border-black/10 bg-white p-6 text-center">
            <h1 className="text-lg font-black">This program isn’t available</h1>
            <p className="mt-2 text-sm text-black/50">
              {loadError || "Ask the business for a new loyalty link."}
            </p>
          </section>
        ) : success ? (
          <section className="rounded-3xl border border-black/10 bg-white p-6 text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#D7FF45] text-xl font-black">
              ✓
            </span>
            <h1 className="mt-4 text-2xl font-black">You’re in, {success.name}!</h1>
            <p className="mt-2 text-sm leading-6 text-black/55">
              You joined {program.name}. Show this loyalty code at{" "}
              {program.businessName} when you visit.
            </p>
            {success.loyaltyCode && (
              <p className="mt-5 rounded-2xl bg-[#F6F6F2] px-4 py-3 font-mono text-lg font-black tracking-wider">
                {success.loyaltyCode}
              </p>
            )}
          </section>
        ) : (
          <>
            <section
              className="rounded-3xl p-6"
              style={{ backgroundColor: themeColor }}
            >
              <div className="flex items-center gap-3">
                {program.businessLogo ? (
                  <img
                    src={program.businessLogo}
                    alt=""
                    className="h-10 w-10 rounded-full object-cover"
                  />
                ) : (
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-black text-xs font-black text-white">
                    {program.businessName.slice(0, 2).toUpperCase()}
                  </span>
                )}
                <b className="text-xs uppercase">{program.businessName}</b>
              </div>
              <h1 className="mt-8 text-3xl font-black leading-tight tracking-[-.05em]">
                {program.name}
              </h1>
              {programDescription && (
                <p className="mt-3 text-sm font-medium text-black/65">
                  {programDescription}
                </p>
              )}
            </section>

            <form
              onSubmit={submit}
              className="mt-4 space-y-3 rounded-3xl border border-black/10 bg-white p-5"
            >
              <div>
                <h2 className="text-base font-black">Join and get your card</h2>
                <p className="mt-1 text-xs text-black/45">
                  Enter your details to become a member.
                </p>
              </div>
              <input
                value={form.fullName}
                onChange={setField("fullName")}
                autoComplete="name"
                maxLength={200}
                required
                placeholder="Full name"
                aria-label="Full name"
                className="h-12 w-full rounded-xl border border-black/15 px-3 text-sm outline-none focus:border-black"
              />
              <input
                value={form.phone}
                onChange={setField("phone")}
                type="tel"
                inputMode="tel"
                maxLength={15}
                autoComplete="tel"
                required
                placeholder="Phone number"
                aria-label="Phone number"
                className="h-12 w-full rounded-xl border border-black/15 px-3 text-sm outline-none focus:border-black"
              />
              <input
                value={form.email}
                onChange={setField("email")}
                type="email"
                autoComplete="email"
                placeholder="Email (optional)"
                aria-label="Email (optional)"
                className="h-12 w-full rounded-xl border border-black/15 px-3 text-sm outline-none focus:border-black"
              />
              <input
                value={form.address}
                onChange={setField("address")}
                autoComplete="street-address"
                placeholder="Address (optional)"
                aria-label="Address (optional)"
                className="h-12 w-full rounded-xl border border-black/15 px-3 text-sm outline-none focus:border-black"
              />
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-black/45">
                  Birthday (optional)
                </span>
                <input
                  value={form.birthday}
                  onChange={setField("birthday")}
                  type="date"
                  max={new Date().toISOString().slice(0, 10)}
                  className="h-12 w-full rounded-xl border border-black/15 px-3 text-sm outline-none focus:border-black"
                />
              </label>
              {submitError && (
                <p
                  role="alert"
                  className="rounded-xl bg-[#FFE6DD] px-3 py-2 text-xs font-bold text-[#B43A16]"
                >
                  {submitError}
                </p>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="flex h-12 w-full items-center justify-center rounded-full bg-black px-4 text-sm font-black text-white transition hover:bg-black/80 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? "Joining…" : `Join ${program.name}`}
              </button>
            </form>
          </>
        )}
        <p className="mt-5 text-center text-[10px] text-black/35">
          Powered by Syncgo
        </p>
      </div>
    </main>
  );
}
