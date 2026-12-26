import { useEffect } from 'react';
import { PRODUCT_NAME } from '../config/product';

let workspaceName = PRODUCT_NAME;
let pageTitle: string | null = null;

function show(): void {
  document.title = pageTitle ? `${pageTitle} | ${workspaceName}` : workspaceName;
}

/**
 * Names the workspace in the tab title, and in the name iOS gives an installed app. TenantProvider
 * calls it with the organisation name once the tenant is known.
 */
export function setWorkspaceTitle(name: string): void {
  workspaceName = name;
  show();
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', name);
}

/**
 * The tab title of a page, "<title> | <workspace>", back to the workspace's name when it closes. The
 * shared frames call it (`PortfolioDetailWorkspaceShell`, `PageHeader`, `ReportLayout`): a page calls
 * it itself only when it draws its own title.
 */
export function usePageTitle(title: string | null): void {
  useEffect(() => {
    if (!title) return undefined;
    pageTitle = title;
    show();
    return () => {
      pageTitle = null;
      show();
    };
  }, [title]);
}
