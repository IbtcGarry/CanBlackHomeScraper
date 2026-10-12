"use client";

import { useState } from "react";
import type { ConnectionDTO, SessionResponse } from "@/app/lib/types";
import CanvasHelper from "./CanvasHelper";

const METHOD_NOTE: Record<NonNullable<ConnectionDTO["method"]>, string> = {
  sso: "School sign-in",
  token: "Access token",
  password: "Email + password",
  feed: "Calendar feed",
};

type Step = { text: string; link?: { href: string; label: string } };
type Option = {
  id: string;
  label: string;
  steps: Step[];
  fields: { key: string; label: string; type?: string; placeholder?: string }[];
  note?: string;
};

/**
 * What each Connect form asks for, with plain step-by-step instructions
 * for finding it. It's a one-time thing: once saved, the site remembers it.
 */
const FORMS: Record<ConnectionDTO["name"], Option[]> = {
  canvas: [
    {
      id: "feed",
      label: "Calendar link",
      steps: [
        {
          text: "Open your Canvas calendar (sign in with your NetID if asked).",
          link: { href: "https://canvas.uic.edu/calendar", label: "Open Canvas calendar ↗" },
        },
        { text: "At the bottom right, click “Calendar Feed”." },
        { text: "Copy the link in the box that pops up and paste it below." },
      ],
      fields: [
        { key: "icsUrl", label: "Calendar link", placeholder: "https://canvas.uic.edu/feeds/calendars/user_….ics" },
      ],
    },
  ],
  blackboard: [
    {
      id: "feed",
      label: "Calendar link",
      steps: [
        {
          text: "Open your Blackboard calendar (sign in with your NetID if asked).",
          link: { href: "https://uic.blackboard.com/ultra/calendar", label: "Open Blackboard calendar ↗" },
        },
        { text: "Click the ⚙ gear (calendar settings) at the top right of the calendar." },
        { text: "Click the 3 dots (⋯) at the top, then “Share Calendar”." },
        { text: "Click “Generate link” if it asks, then copy the link and paste it below." },
      ],
      fields: [
        {
          key: "icsUrl",
          label: "Calendar link",
          placeholder: "https://uic.blackboard.com/webapps/calendar/calendarFeed/….ics",
        },
      ],
    },
  ],
  gradescope: [
    {
      id: "password",
      label: "Email + password",
      steps: [
        { text: "Enter the email and password you use on gradescope.com." },
        {
          text: "Always signed in with “School Credentials”? Set a Gradescope password first: use “Forgot your password?” with your school email.",
          link: { href: "https://www.gradescope.com/reset_password", label: "Set a Gradescope password ↗" },
        },
      ],
      fields: [
        { key: "email", label: "Gradescope email", type: "email" },
        { key: "password", label: "Gradescope password", type: "password" },
      ],
    },
  ],
};

/**
 * One row per source, each with its own Connect button that turns into a
 * green "✓ Connected" badge with a small × to disconnect.
 *
 * School sign-in sources (only when running on your own computer) open a
 * Chrome window on that site's login. Everything else — and every source
 * when hosted — connects with a small form: a calendar feed link, a Canvas
 * access token, or a Gradescope email + password. The server test-syncs it
 * before saving, so "Connected" means it actually works.
 */
export default function ConnectionsScreen({
  session,
  onConnect,
  onSubmitForm,
  onDisconnect,
  onDone,
}: {
  session: SessionResponse | null;
  onConnect: (c: ConnectionDTO) => void;
  /** Resolves to an error message, or null once connected. */
  onSubmitForm: (c: ConnectionDTO, fields: Record<string, string>) => Promise<string | null>;
  onDisconnect: (c: ConnectionDTO) => void;
  onDone: () => void;
}) {
  const connections = session?.connections ?? [];
  const anyConnected = connections.some((c) => c.status === "connected");
  // Which source's form is open.
  const [open, setOpen] = useState<ConnectionDTO["name"] | null>(null);
  // Canvas's optional one-click bookmark shortcut instead of the steps.
  const [canvasShortcut, setCanvasShortcut] = useState(false);

  return (
    <div className="login">
      <div className="login-card">
        <img className="login-logo" src="/uic-logo.png" alt="UIC" width={64} height={64} />
        <h1>Connect your accounts</h1>
        <p className="sub">Connect each one to pull its due dates into your calendar.</p>

        {!session ? (
          <div className="status">
            Checking your connections<span className="dots" />
          </div>
        ) : (
          <ul className="conns">
            {connections.map((c) => (
              <li key={c.name} className={`conn-wrap ${c.status}`}>
                <div className={`conn ${c.status}`}>
                  <span className={`conn-icon ${c.name}`} aria-hidden="true">
                    {c.label[0]}
                  </span>
                  <div className="conn-body">
                    <div className="conn-name">{c.label}</div>
                    <div className="conn-note">
                      {c.status === "connecting"
                        ? "Finish signing in in the Chrome window…"
                        : c.error ??
                          (c.status === "connected" && c.method
                            ? METHOD_NOTE[c.method]
                            : c.connectWith === "browser"
                              ? `${c.host ?? ""} · School sign-in`
                              : "Not connected")}
                    </div>
                  </div>

                  {c.status === "connected" ? (
                    <span className="conn-actions">
                      <span className="badge" title="Connected">
                        ✓ Connected
                      </span>
                      <button
                        type="button"
                        className="x"
                        onClick={() => onDisconnect(c)}
                        disabled={Boolean(session.connecting)}
                        title={`Disconnect ${c.label}`}
                        aria-label={`Disconnect ${c.label}`}
                      >
                        ×
                      </button>
                    </span>
                  ) : c.status === "connecting" ? (
                    <span className="badge pending">
                      Connecting<span className="dots" />
                    </span>
                  ) : open === c.name ? null : (
                    <button
                      type="button"
                      className="connect"
                      onClick={() => (c.connectWith === "browser" ? onConnect(c) : setOpen(c.name))}
                      disabled={Boolean(session.connecting)}
                    >
                      Connect
                    </button>
                  )}
                </div>

                {open === c.name && c.status !== "connected" && c.name === "canvas" && canvasShortcut && (
                  <CanvasHelper onPaste={() => setCanvasShortcut(false)} />
                )}
                {open === c.name && c.status !== "connected" && !(c.name === "canvas" && canvasShortcut) && (
                  <ConnectForm
                    onShortcut={c.name === "canvas" ? () => setCanvasShortcut(true) : undefined}
                    source={c}
                    onCancel={() => setOpen(null)}
                    onSubmit={async (fields) => {
                      const err = await onSubmitForm(c, fields);
                      if (!err) setOpen(null);
                      return err;
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        )}

        {session?.connecting && (
          <p className="hint">
            Sign in with your NetID and 2FA. For Gradescope, pick your school from the list. The window
            closes by itself when you&apos;re done.
          </p>
        )}

        <button
          type="button"
          className="primary"
          onClick={onDone}
          disabled={!anyConnected || Boolean(session?.connecting)}
        >
          Open calendar →
        </button>
      </div>
    </div>
  );
}

function ConnectForm({
  source,
  onSubmit,
  onCancel,
  onShortcut,
}: {
  source: ConnectionDTO;
  onSubmit: (fields: Record<string, string>) => Promise<string | null>;
  onCancel: () => void;
  /** Canvas only: switch to the one-click bookmark instead. */
  onShortcut?: () => void;
}) {
  const options = FORMS[source.name];
  const [optionId, setOptionId] = useState(options[0]!.id);
  const option = options.find((o) => o.id === optionId) ?? options[0]!;
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="conn-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        // Only send the chosen option's fields.
        const fields = Object.fromEntries(option.fields.map((f) => [f.key, values[f.key] ?? ""]));
        const err = await onSubmit(fields);
        setBusy(false);
        setError(err);
      }}
    >
      {options.length > 1 && (
        <div className="choice" role="tablist">
          {options.map((o) => (
            <button
              key={o.id}
              type="button"
              role="tab"
              aria-selected={o.id === option.id}
              className={o.id === option.id ? "on" : ""}
              onClick={() => {
                setOptionId(o.id);
                setError(null);
              }}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}

      <p className="once">One-time setup — once it&apos;s connected, the site remembers it.</p>
      <ol className="steps">
        {option.steps.map((step, i) => (
          <li key={i}>
            {step.text}
            {step.link && (
              <>
                {" "}
                <a className="step-link" href={step.link.href} target="_blank" rel="noreferrer">
                  {step.link.label}
                </a>
              </>
            )}
          </li>
        ))}
      </ol>

      {option.fields.map((f, i) => (
        <label key={f.key}>
          {f.label}
          <input
            type={f.type ?? "url"}
            autoFocus={i === 0}
            autoComplete={f.type === "password" ? "off" : f.type === "email" ? "email" : "off"}
            placeholder={f.placeholder}
            value={values[f.key] ?? ""}
            onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
          />
        </label>
      ))}
      {option.note && <p className="conn-help">{option.note}</p>}
      {error && <p className="conn-err">{error}</p>}
      <div className="conn-form-actions">
        {onShortcut && (
          <button type="button" className="linkbtn shortcut" onClick={onShortcut} disabled={busy}>
            one-click shortcut
          </button>
        )}
        <button type="button" className="linkbtn" onClick={onCancel} disabled={busy}>
          cancel
        </button>
        <button type="submit" className="connect" disabled={busy}>
          {busy ? "Checking… please be patient" : "Save & connect"}
        </button>
      </div>
    </form>
  );
}
