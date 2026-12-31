import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { logo, Button } from "../../components/ui";
import { useStore } from "../../state/store";
export default function StaffLogin() {
  const signIn = useStore((s) => s.signIn),
    navigate = useNavigate();
  const [invalid, setInvalid] = useState(false);
  return (
    <div className="auth-v2">
      <header className="!justify-start !gap-3">
        <Link to="/">
          <img width="88" alt="AZCADE" src={logo} />
        </Link>
        <span className="muted">Review console</span>
      </header>
      <main>
        <h1>Sign in</h1>
        <p>AZCADE staff only. Builders sign in to Studio.</p>
        <form
          className="grid gap-4 mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            const field = e.currentTarget.elements.namedItem(
              "access",
            ) as HTMLInputElement;
            if (field.value.trim().toUpperCase() !== "DEMO") {
              field.value = "";
              setInvalid(true);
              return;
            }
            field.value = "";
            signIn({ email: "reviewer@azcade.example", role: "admin" });
            navigate("/admin/queue");
          }}
        >
          <label className="field-label !text-[#a6afbd]">
            Reviewer access token
            <input
              className="!text-white"
              name="access"
              autoComplete="off"
              required
              type="password"
              placeholder="Paste your access token"
              onChange={() => setInvalid(false)}
            />
          </label>
          {invalid && <span role="alert">Use DEMO for the local preview.</span>}
          <Button>Sign in</Button>
          <p className="text-xs">
            Demo access only. Use <strong className="text-white">DEMO</strong>{" "}
            to preview. <Link to="/studio/sign-in">Builder sign in</Link>
          </p>
        </form>
      </main>
    </div>
  );
}
