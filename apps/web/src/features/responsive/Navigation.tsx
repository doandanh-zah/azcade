import { Link, NavLink } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { useState } from "react";
import { logo } from "../../components/ui";
export function Navigation({ studio = false }: { studio?: boolean }) {
  const [open, toggle] = useState(false);
  const items = studio
    ? [
        ["Dashboard", "/studio/dashboard"],
        ["Games", "/studio/games"],
        ["Create game", "/studio/create"],
        ["Analytics & payouts", "/studio/payouts"],
        ["Builder tools", "/studio/tools"],
        ["Account", "/studio/account"],
        ["View the store", "/"],
      ]
    : [
        ["How it works", "/#how"],
        ["Listing examples", "/listing"],
        ["Pricing", "/#pricing"],
        ["FAQ", "/#faq"],
        ["Staff console", "/admin/sign-in"],
      ];
  return (
    <header
      className="compact-nav"
      onKeyDown={(e) => {
        if (e.key === "Escape") toggle(false);
      }}
    >
      <Link to="/" onClick={() => toggle(false)}>
        <img src={logo} width="90" alt="AZCADE" />
      </Link>
      {studio ? (
        <strong>Studio</strong>
      ) : (
        <Link className="outline-link" to="/studio/sign-in">
          Sign in to Studio
        </Link>
      )}
      <button
        aria-expanded={open}
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => toggle(!open)}
      >
        {open ? <X /> : <Menu />}
      </button>
      {open && (
        <nav>
          {items.map(([name, url]) => (
            <NavLink key={url} to={url} onClick={() => toggle(false)}>
              {name}
            </NavLink>
          ))}
        </nav>
      )}
    </header>
  );
}
