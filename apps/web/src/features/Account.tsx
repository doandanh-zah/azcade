import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useStore } from "../state/store";
import { Panel, Button } from "../components/ui";
export function Account() {
  const session = useStore((s) => s.session);
  const signOut = useStore((s) => s.signOut);
  const wallet = useStore((s) => s.wallet);
  const setWallet = useStore((s) => s.setWallet);
  const navigate = useNavigate();
  const [address, setAddress] = useState(wallet);
  const [saved, setSaved] = useState(false);
  return (
    <div className="account-view">
      <main>
        <h1 className="page-title">Account</h1>
        <p className="muted">Manage your studio account.</p>
        <Panel className="mt-6">
          <h2 className="font-semibold text-lg mb-4">Profile</h2>
          <label className="field-label">
            Email
            <input readOnly value={session?.email || "maker@studio.example"} />
          </label>
          <form
            className="mt-6 grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              setWallet(address.trim());
              setSaved(true);
            }}
          >
            <label className="field-label">
              Payout wallet
              <input
                placeholder="Wallet address"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  setSaved(false);
                }}
              />
            </label>
            <Button type="submit">Save changes</Button>
            {saved && <p role="status">Saved locally.</p>}
          </form>
          <Button
            className="secondary mt-6"
            onClick={() => {
              signOut();
              navigate("/studio/sign-in");
            }}
          >
            Sign out
          </Button>
        </Panel>
      </main>
    </div>
  );
}
