import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { Article, ArticleListItem, PublicUser } from '@stubbi/shared';
import {
  adminUser,
  apiError,
  bodyOf,
  callsTo,
  requesterUser,
  resetApiStub,
  stubApiAs,
} from '../../test/stubApi.ts';
import type { StubbedEndpoints } from '../../test/stubApi.ts';
import { ArticleEditPage, articleEditAction, articleEditLoader } from './ArticleEditPage.tsx';
import { ArticlePage, articleAction, articleLoader } from './ArticlePage.tsx';
import { HelpPage, helpLoader } from './HelpPage.tsx';

afterEach(async () => {
  cleanup();
  await resetApiStub();
});

const supportUser: PublicUser = {
  id: 3,
  email: 'sam@example.com',
  fullName: 'Sam Support',
  role: 'SUPPORT',
  mustChangePassword: false,
  twoFactorEnabled: true,
  mustSetUpTwoFactor: false,
};

function item(overrides: Partial<ArticleListItem> = {}): ArticleListItem {
  return {
    id: 1,
    title: 'How to reset your VPN token',
    category: { id: 4, name: 'Network' },
    isPublished: true,
    isInternal: false,
    summary: 'Open the VPN app and click Reset.',
    updatedAt: '2026-11-15T09:00:00.000Z',
    ...overrides,
  };
}

function article(overrides: Partial<Article> = {}): Article {
  return {
    ...item(),
    body: '## Steps\n\n1. Open the **VPN** app.',
    createdBy: { id: 3, fullName: 'Sam Support' },
    updatedBy: { id: 3, fullName: 'Sam Support' },
    createdAt: '2026-11-14T09:00:00.000Z',
    actions: { canEdit: false, canDelete: false },
    ...overrides,
  };
}

const page = (items: ArticleListItem[]) =>
  Response.json({ items, page: 1, pageSize: 100, total: items.length });

const categories = () =>
  Response.json([
    { id: 1, name: 'Hardware', isActive: true, team: null },
    { id: 4, name: 'Network', isActive: true, team: null },
  ]);

async function renderAt(user: PublicUser, path: string, endpoints: StubbedEndpoints) {
  const fetchStub = await stubApiAs(user, endpoints);
  const router = createMemoryRouter(
    [
      { path: '/help', element: <HelpPage />, loader: helpLoader },
      {
        path: '/help/new',
        element: <ArticleEditPage />,
        loader: articleEditLoader,
        action: articleEditAction,
      },
      {
        path: '/help/:id',
        element: <ArticlePage />,
        loader: articleLoader,
        action: articleAction,
      },
      {
        path: '/help/:id/edit',
        element: <ArticleEditPage />,
        loader: articleEditLoader,
        action: articleEditAction,
      },
      { path: '/forbidden', element: <p>Forbidden page</p> },
      { path: '/tickets/new', element: <p>New ticket page</p> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return { fetchStub, router };
}

describe('HelpPage', () => {
  it('groups the articles by category, each a link', async () => {
    await renderAt(requesterUser, '/help', {
      'GET /api/articles': () =>
        page([
          item({ id: 7, title: 'Replace a toner', category: { id: 1, name: 'Hardware' } }),
          item(),
        ]),
    });

    expect(await screen.findByRole('heading', { level: 1, name: 'Help' })).toBeTruthy();
    const network = within(screen.getByRole('region', { name: 'Network' }));
    expect(
      network.getByRole('link', { name: 'How to reset your VPN token' }).getAttribute('href'),
    ).toBe('/help/1');
    expect(network.getByText('Open the VPN app and click Reset.')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Hardware' })).toBeTruthy();
    // Requesters write no articles.
    expect(screen.queryByRole('link', { name: 'Write an article' })).toBeNull();
  });

  it('searches through the address and lists the best matches with their category', async () => {
    const { fetchStub } = await renderAt(requesterUser, '/help', {
      'GET /api/articles': ({ url }) =>
        page(url.searchParams.get('q') ? [item({ id: 9, title: 'Printer jammed' })] : [item()]),
    });

    fireEvent.change(await screen.findByLabelText('Search the articles'), {
      target: { value: 'printer' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByText('1 article, the best match first')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Printer jammed' })).toBeTruthy();
    const asked = callsTo(fetchStub, 'GET', '/api/articles').map(([input]) =>
      new URL(input, 'http://localhost').searchParams.get('q'),
    );
    expect(asked).toEqual([null, 'printer']);
  });

  it('says so when nothing matches', async () => {
    await renderAt(requesterUser, '/help?q=zzz', { 'GET /api/articles': () => page([]) });
    expect(await screen.findByText('No article matches "zzz".')).toBeTruthy();
  });

  it('shows Support the drafts and internal articles, marked, and lets them write one', async () => {
    await renderAt(supportUser, '/help', {
      'GET /api/articles': () => page([item({ isPublished: false, isInternal: true })]),
    });

    expect(
      (await screen.findByRole('link', { name: 'Write an article' })).getAttribute('href'),
    ).toBe('/help/new');
    expect(screen.getByText('Draft')).toBeTruthy();
    expect(screen.getByText('Internal').getAttribute('title')).toBe(
      'Only Support and Admin can read it',
    );
  });
});

describe('ArticlePage', () => {
  it('shows the article as formatted text, with who changed it last', async () => {
    await renderAt(requesterUser, '/help/1', {
      'GET /api/articles/1': () => Response.json(article()),
    });

    expect(
      await screen.findByRole('heading', { level: 1, name: 'How to reset your VPN token' }),
    ).toBeTruthy();
    expect(screen.getByText('VPN', { selector: 'strong' })).toBeTruthy();
    expect(screen.getByText(/Updated/).textContent).toMatch(/by Sam Support$/);
    expect(screen.queryByRole('group', { name: 'Article actions' })).toBeNull();
  });

  it('offers editing and, to admins, deleting', async () => {
    const { fetchStub, router } = await renderAt(adminUser, '/help/1', {
      'GET /api/articles/1': () =>
        Response.json(article({ actions: { canEdit: true, canDelete: true } })),
      'DELETE /api/articles/1': () => new Response(null, { status: 204 }),
      'GET /api/articles': () => page([]),
    });

    const actions = within(await screen.findByRole('group', { name: 'Article actions' }));
    expect(actions.getByRole('link', { name: 'Edit article' }).getAttribute('href')).toBe(
      '/help/1/edit',
    );

    fireEvent.click(actions.getByRole('button', { name: 'Delete' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Delete article' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Delete article' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/help'));
    expect(callsTo(fetchStub, 'DELETE', '/api/articles/1')).toHaveLength(1);
  });
});

describe('ArticleEditPage', () => {
  it('writes a new article and shows it', async () => {
    const { fetchStub, router } = await renderAt(supportUser, '/help/new', {
      'GET /api/categories': categories,
      'POST /api/articles': ({ init }) =>
        Response.json(article({ id: 12, ...(bodyOf(init) as object) }), { status: 201 }),
      'GET /api/articles/12': () => Response.json(article({ id: 12 })),
    });

    fireEvent.change(await screen.findByLabelText('Title'), {
      target: { value: 'Printer on floor 2' },
    });
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'Open the cover.' } });
    fireEvent.click(screen.getByLabelText(/^Published/));
    fireEvent.click(screen.getByRole('button', { name: 'Save article' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/help/12'));
    const [, init] = callsTo(fetchStub, 'POST', '/api/articles')[0]!;
    expect(bodyOf(init)).toEqual({
      title: 'Printer on floor 2',
      body: 'Open the cover.',
      categoryId: 1,
      isPublished: true,
      isInternal: false,
    });
  });

  it('explains mistakes next to their fields, without asking the API', async () => {
    const { fetchStub } = await renderAt(supportUser, '/help/new', {
      'GET /api/categories': categories,
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Save article' }));

    expect(await screen.findByText('The title must be at least 5 characters long.')).toBeTruthy();
    expect(screen.getByText('Choose a category.')).toBeTruthy();
    expect(screen.getByText('Write the article.')).toBeTruthy();
    expect(callsTo(fetchStub, 'POST', '/api/articles')).toHaveLength(0);
  });

  it("edits an article with its current values, and shows the API's message", async () => {
    await renderAt(supportUser, '/help/1/edit', {
      'GET /api/categories': categories,
      'GET /api/articles/1': () =>
        Response.json(article({ isInternal: true, actions: { canEdit: true, canDelete: false } })),
      'PATCH /api/articles/1': () => apiError(500, 'INTERNAL_ERROR', 'Something went wrong.'),
    });

    expect(await screen.findByRole('heading', { name: 'Edit article' })).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Title').value).toBe(
      'How to reset your VPN token',
    );
    expect(screen.getByLabelText<HTMLSelectElement>('Category').value).toBe('4');
    expect(screen.getByLabelText<HTMLInputElement>(/^Internal/).checked).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Save article' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong.');
  });

  it('sends requesters to the forbidden page', async () => {
    await renderAt(requesterUser, '/help/new', {});
    expect(await screen.findByText('Forbidden page')).toBeTruthy();
  });
});
