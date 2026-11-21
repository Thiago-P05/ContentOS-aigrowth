import { renderToString } from "react-dom/server";
import { FixtureApp } from "./scripts-list-browser-app";

export function renderFixtureHtml() {
  return renderToString(<FixtureApp />);
}
