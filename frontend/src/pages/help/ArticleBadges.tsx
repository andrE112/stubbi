import type { ArticleListItem } from '@stubbi/shared';
import { Badge } from '../../components/Badge/Badge.tsx';

/**
 * "Draft" and "Internal" next to an article's title. Only Support and Admin ever get such
 * articles from the API, so requesters never see these badges.
 */
export function ArticleBadges({
  article,
}: {
  article: Pick<ArticleListItem, 'isPublished' | 'isInternal'>;
}) {
  return (
    <>
      {!article.isPublished && <Badge tone="warning">Draft</Badge>}
      {article.isInternal && (
        <Badge tone="info" title="Only Support and Admin can read it">
          Internal
        </Badge>
      )}
    </>
  );
}
