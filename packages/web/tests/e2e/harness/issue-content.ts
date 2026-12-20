import type { Page, Response } from "@playwright/test";

function isIssueSave(response: Response, issueId: string): boolean {
  return (
    new URL(response.url()).pathname === `/api/issues/${issueId}` &&
    response.request().method() === "PATCH"
  );
}

export function savedIssueContent(response: Response): unknown {
  const body = response.request().postDataJSON() as {
    update?: { content?: unknown };
  };
  return body.update?.content;
}

/**
 * Wait for the next save of an issue whose final content is read only after
 * the action that commits it. Register before that action.
 */
export function waitForIssueSave(
  page: Page,
  issueId: string,
): Promise<Response> {
  return page.waitForResponse((response) => isIssueSave(response, issueId));
}

/** Register before editing/blurring so an earlier autosave cannot satisfy it. */
export function waitForIssueContentSave(
  page: Page,
  issueId: string,
  content: string,
): Promise<Response> {
  return page.waitForResponse(
    (response) =>
      isIssueSave(response, issueId) && savedIssueContent(response) === content,
  );
}
