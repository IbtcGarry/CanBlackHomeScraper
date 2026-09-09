import { canvasConnector } from "./canvas";
import { blackboardConnector } from "./blackboard";
import { gradescopeConnector } from "./gradescope";
import type { Connector } from "./types";

export const connectors: Connector[] = [
  canvasConnector,
  blackboardConnector,
  gradescopeConnector,
];

export * from "./types";
