import { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { PrivyProvider, useLogin, usePrivy } from "@privy-io/react-auth";

function readAccentColor() {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") {
    return undefined;
  }
  const styles = getComputedStyle(document.documentElement);
  const value =
    styles.getPropertyValue("--web-color-accent").trim() ||
    styles.getPropertyValue("--web-color-action-primary").trim();
  return value || undefined;
}

function extractUserSummary(user) {
  const userId =
    typeof user?.id === "string" && user.id.trim() ? user.id.trim() : null;
  const linked = Array.isArray(user?.linkedAccounts)
    ? user.linkedAccounts
    : Array.isArray(user?.linked_accounts)
      ? user.linked_accounts
      : [];
  const emailFromLinked =
    linked.find((item) => item?.type === "email" && typeof item.address === "string")
      ?.address ||
    linked.find((item) => typeof item?.email === "string" && item.email)?.email ||
    null;
  const email =
    user?.email?.address ||
    user?.google?.email ||
    user?.github?.email ||
    emailFromLinked ||
    null;
  return { email, userId };
}

function PrivyBridge({ bridge }) {
  const { ready, authenticated, user, getAccessToken, logout } = usePrivy();
  const latestRef = useRef({
    ready,
    authenticated,
    user,
    getAccessToken,
    logout,
  });
  latestRef.current = { ready, authenticated, user, getAccessToken, logout };

  const { login } = useLogin({
    onComplete: async ({ user: completedUser }) => {
      const pending = bridge.pendingLogin;
      if (!pending) return;
      bridge.pendingLogin = null;
      try {
        const rawToken = await latestRef.current.getAccessToken();
        const accessToken =
          typeof rawToken === "string" && rawToken.trim() ? rawToken.trim() : null;
        if (!accessToken) {
          pending.reject(new Error("Privy did not return an access token."));
          return;
        }
        const summary = extractUserSummary(completedUser || latestRef.current.user);
        pending.resolve({ accessToken, ...summary });
      } catch (error) {
        pending.reject(
          error instanceof Error
            ? error
            : new Error("Could not read Privy access token."),
        );
      }
    },
    onError: (errorCode) => {
      const pending = bridge.pendingLogin;
      if (!pending) return;
      bridge.pendingLogin = null;
      if (errorCode === "exited_auth_flow") {
        pending.reject(new Error("Privy sign-in was cancelled."));
        return;
      }
      const message =
        typeof errorCode === "string" && errorCode.trim()
          ? `Privy sign-in failed (${errorCode}).`
          : errorCode?.message || "Privy sign-in failed.";
      pending.reject(new Error(message));
    },
  });

  useEffect(() => {
    bridge.getState = () => latestRef.current;
    bridge.triggerLogin = () => login();
    if (ready) {
      bridge.isReady = true;
      const waiters = bridge.readyWaiters.splice(0, bridge.readyWaiters.length);
      for (const resolve of waiters) resolve();
    }
  }, [bridge, login, ready, authenticated, user]);

  return null;
}

export function createPrivyBrowserClient({ appId } = {}) {
  if (typeof appId !== "string" || !appId.trim()) {
    throw new TypeError("Valid Privy appId required");
  }
  if (typeof document === "undefined" || !document.body) {
    throw new Error("Browser document required for Privy modal");
  }

  let container = document.getElementById("azcade-privy-root");
  if (!container) {
    container = document.createElement("div");
    container.id = "azcade-privy-root";
    document.body.appendChild(container);
  }

  const bridge = {
    isReady: false,
    readyWaiters: [],
    pendingLogin: null,
    getState: () => ({
      ready: false,
      authenticated: false,
      user: null,
      getAccessToken: async () => null,
      logout: async () => {},
    }),
    triggerLogin: () => {
      throw new Error("Privy modal is not ready yet.");
    },
  };

  function waitForReady(timeoutMs = 15000) {
    if (bridge.isReady) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = bridge.readyWaiters.indexOf(onReady);
        if (index >= 0) bridge.readyWaiters.splice(index, 1);
        reject(new Error("Privy initialization timed out."));
      }, timeoutMs);
      function onReady() {
        clearTimeout(timer);
        resolve();
      }
      bridge.readyWaiters.push(onReady);
    });
  }

  const accentColor = readAccentColor();
  const appearance = {
    theme: "light",
    ...(accentColor ? { accentColor } : {}),
    logo: "/assets/brand/favicon-192.png",
  };

  const root = createRoot(container);
  root.render(
    <PrivyProvider
      appId={appId.trim()}
      config={{
        appearance,
        loginMethods: ["email", "google", "github", "twitter"],
      }}
    >
      <PrivyBridge bridge={bridge} />
    </PrivyProvider>,
  );

  return Object.freeze({
    async openLogin() {
      await waitForReady();
      const current = bridge.getState();
      if (current.authenticated) {
        const rawToken = await current.getAccessToken();
        const accessToken =
          typeof rawToken === "string" && rawToken.trim() ? rawToken.trim() : null;
        if (accessToken) {
          return { accessToken, ...extractUserSummary(current.user) };
        }
      }
      if (bridge.pendingLogin) {
        throw new Error("Privy login modal is already open.");
      }
      return await new Promise((resolve, reject) => {
        bridge.pendingLogin = { resolve, reject };
        try {
          bridge.triggerLogin();
        } catch (error) {
          bridge.pendingLogin = null;
          reject(error);
        }
      });
    },
    async restoreSession() {
      await waitForReady();
      const current = bridge.getState();
      if (!current.authenticated) return null;
      const rawToken = await current.getAccessToken();
      const accessToken =
        typeof rawToken === "string" && rawToken.trim() ? rawToken.trim() : null;
      if (!accessToken) return null;
      return { accessToken, ...extractUserSummary(current.user) };
    },
    async logout() {
      if (bridge.pendingLogin) {
        const pending = bridge.pendingLogin;
        bridge.pendingLogin = null;
        pending.reject(new Error("Privy sign-in was cancelled."));
      }
      await waitForReady();
      const current = bridge.getState();
      if (typeof current.logout === "function") {
        await current.logout();
      }
    },
  });
}
