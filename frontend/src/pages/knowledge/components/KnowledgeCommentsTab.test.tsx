import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import KnowledgeCommentsTab from './KnowledgeCommentsTab';

const at = '2026-11-12T10:00:00Z';
const renderTab = (activities: any[]) => render(
  <KnowledgeCommentsTab activities={activities} canComment={false} text="" onTextChange={vi.fn()} onPost={vi.fn()} posting={false} />,
);

describe('KnowledgeCommentsTab', () => {
  it('shows what people wrote, and nothing of the versions, changes and steps of a review', () => {
    const { container } = renderTab([
      { id: 'a-1', type: 'comment', content: 'Is the phone number right?', author_name: 'Marie Dupont', created_at: at },
      { id: 'a-2', type: 'change', content: 'Version 2 created', author_name: 'Marie Dupont', created_at: at },
      { id: 'a-3', type: 'change', content: 'Document updated', author_name: 'Marie Dupont', created_at: at },
      { id: 'a-4', type: 'decision', content: 'Changes requested by reviewer: Add the contacts: phone, email', author_name: 'Paul Martin', created_at: at },
      { id: 'a-5', type: 'decision', content: 'Approved as approver: Clear', author_name: 'Zoe Blanc', created_at: at },
      { id: 'a-6', type: 'decision', content: 'Approved as reviewer', author_name: 'Paul Martin', created_at: at },
      { id: 'a-7', type: 'decision', content: 'Workflow approved and document published', author_name: 'Zoe Blanc', created_at: at },
    ]);
    const entries = Array.from(container.querySelectorAll('.MuiTypography-body2')).map((line) => line.textContent);
    expect(entries).toEqual([
      'Marie Dupont', 'Is the phone number right?',
      'Paul Martin • Changes requested', 'Add the contacts: phone, email',
      'Zoe Blanc • Approved', 'Clear',
    ]);
  });

  it('says that there is no comment when the document only changed', () => {
    renderTab([{ id: 'a-1', type: 'change', content: 'Document created', created_at: at }]);
    expect(screen.getByText('No comments yet.')).toBeInTheDocument();
  });
});
