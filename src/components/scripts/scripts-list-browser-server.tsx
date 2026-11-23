import { renderToString } from "react-dom/server";
import { FixtureApp, createFixtureState, type FixtureState } from "./scripts-list-browser-app";

export { createFixtureState };

export function renderFixtureHtml(state: FixtureState) {
  return renderToString(<FixtureApp state={state} />);
}
