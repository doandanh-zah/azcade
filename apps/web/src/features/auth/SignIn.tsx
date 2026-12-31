import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState, Fragment } from "react";
import { Link, useSearchParams, useNavigate } from "react-router-dom";
import { Check, Wallet, ShieldCheck } from "lucide-react";
import { logo, Button } from "../../components/ui";
import { useStore } from "../../state/store";
export default function SignIn({ admin = false }: { admin?: boolean }) {
  const [choice, choose] = useState("email"),
    [expanded, expand] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<{ email: string | undefined }>({
    shouldUnregister: true,
    resolver: zodResolver(
      z.object({
        email: choice === "email" ? z.email() : z.string().optional(),
      }),
    ),
  });
  const signIn = useStore((s) => s.signIn);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const creating = params.get("next") === "create";
  const methods = admin
    ? ["email", "Google"]
    : ["email", "Google", "GitHub", "Phantom"];
  return (
    <div className="auth-v2">
      <header>
        <Link to="/">
          <img src={logo} alt="AZCADE" width="88" />
        </Link>
        <Link to={admin ? "/studio/sign-in" : "/"}>
          ← {admin ? "Builder sign in" : "Back to the store"}
        </Link>
      </header>
      <main>
        {admin && <ShieldCheck size={34} className="text-red-400 mb-4" />}
        <h1>{admin ? "Sign in to Review Console" : "Sign in to Studio"}</h1>
        <p>
          {admin
            ? "AZCADE staff · Review submitted games and revisions."
            : creating
              ? "Sign in to create your first draft."
              : "Access your games and manage releases."}
        </p>
        <div className="grid gap-3 mt-6">
          {methods.map((method) => (
            <Fragment key={method}>
              {method === "Phantom" && (
                <>
                  <div className="flex items-center gap-2 my-3 text-[13px]">
                    <Check size={16} color="#36c99b" />
                    No wallet required to publish.
                  </div>
                  <div className="divider-v2">or use a Solana wallet</div>
                </>
              )}
              <button
                className="method"
                aria-pressed={choice === method}
                onClick={() => {
                  choose(method);
                  expand(true);
                }}
              >
                {method === "Phantom" && <Wallet size={16} />}Continue with{" "}
                {method}
              </button>
            </Fragment>
          ))}
        </div>
        {expanded && (
          <form
            className="panel my-5 grid gap-4"
            onSubmit={handleSubmit(({ email }) => {
              signIn({
                email:
                  choice === "email"
                    ? email!.trim()
                    : choice.toLowerCase() + "@example.test",
                role: admin ? "admin" : "builder",
              });
              navigate(
                admin
                  ? "/admin/queue"
                  : creating
                    ? "/studio/create"
                    : "/studio/dashboard",
                { replace: true },
              );
            })}
          >
            {choice === "email" ? (
              <label className="field-label">
                Email
                <input
                  autoFocus
                  type="email"
                  {...register("email")}
                  required
                  placeholder="you@example.com"
                />
                {errors.email && <small>Enter a valid email address.</small>}
              </label>
            ) : (
              <b>{choice} · Demo account</b>
            )}
            <Button type="submit">
              Enter {admin ? "Review Console" : "Studio"} demo
            </Button>
          </form>
        )}
      </main>
    </div>
  );
}
