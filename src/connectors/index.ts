import { canvasConnector } from "./canvas.js";
import { blackboardConnector } from "./blackboard.js";
import { gradescopeConnector } from "./gradescope.js";
import type { Connector } from "./types.js";

export const connectors: Connector[] = [
  canvasConnector,
  blackboardConnector,
  gradescopeConnector,
];

export * from "./types.js";
