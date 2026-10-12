"use client";

import { useEffect, useRef, useState } from "react";

const CANVAS = "https://canvas.uic.edu";

/**
 * The bookmark's code. It runs on the student's own Canvas tab (so it's
 * signed in as them, through UIC's real sign-in and 2FA), reads their
 * calendar feed link from Canvas's profile API, and opens this site's
 * /connect/canvas page with it. Canvas prefixes JSON with "while(1);".
 */
function bookmarklet(site: string): string {
  const code = `(async()=>{try{const r=await fetch('/api/v1/users/self/profile',{headers:{Accept:'application/json'},credentials:'same-origin'});if(!r.ok)throw 0;const p=JSON.parse((await r.text()).replace(/^while\\(1\\);/,''));const ics=p&&p.calendar&&p.calendar.ics;if(!ics)throw 0;location.href=${JSON.stringify(
    `${site}/connect/canvas`,
  )}+'#ics='+encodeURIComponent(ics)+'&from='+encodeURIComponent(location.origin)}catch(e){alert('Sign in to Canvas first, then click Send to CanBlack again.')}})()`;
  return `javascript:${encodeURI(code)}`;
}

/**
 * Connect Canvas without hunting for links: drag a "Send to CanBlack"
 * bookmark to the bookmarks bar once, sign in to Canvas as usual, click it.
 * Pasting the feed link by hand is still there as a fallback.
 */
export default function CanvasHelper({ onPaste }: { onPaste: () => void }) {
  const link = useRef<HTMLAnchorElement>(null);
  const [site, setSite] = useState("");

  useEffect(() => {
    setSite(window.location.origin);
    // React refuses javascript: hrefs in JSX, so set it directly.
    link.current?.setAttribute("href", bookmarklet(window.location.origin));
  }, []);

  return (
    <div className="conn-form canvas-helper">
      <ol>
        <li>
          Drag this to your bookmarks bar (just once):{" "}
          <a
            ref={link}
            className="bookmarklet"
            onClick={(e) => {
              e.preventDefault();
              alert("Drag this button to your bookmarks bar, then click it while you're on Canvas.");
            }}
            title={site ? `Send your Canvas calendar to ${site}` : undefined}
          >
            Send to CanBlack
          </a>
        </li>
        <li>
          <a href={CANVAS} target="_blank" rel="noreferrer" className="connect open-canvas">
            Open Canvas ↗
          </a>{" "}
          and sign in with your NetID as usual.
        </li>
        <li>On Canvas, click <strong>Send to CanBlack</strong>. You&apos;ll come back here connected.</li>
      </ol>
      <p className="conn-help">
        No bookmarks bar (phone)? Use the app, or{" "}
        <button type="button" className="linkbtn" onClick={onPaste}>
          follow the steps instead
        </button>
        .
      </p>
    </div>
  );
}
