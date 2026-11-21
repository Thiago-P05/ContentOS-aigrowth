import Markdown from "react-markdown";
import remarkBreaks from "remark-breaks";

type ScriptMarkdownPreviewProps = {
  content: string;
  className?: string;
};

export function ScriptMarkdownPreview({ content, className }: ScriptMarkdownPreviewProps) {
  return (
    <div className={className}>
      <Markdown
        skipHtml
        remarkPlugins={[remarkBreaks]}
        components={{
          // Markdown image URLs must not trigger a network request in previews.
          img: ({ alt }) => alt || null,
          // react-markdown's default URL transform returns an empty string for unsafe URLs.
          a: ({ href, children, title }) =>
            href ? <a href={href} title={title}>{children}</a> : <span>{children}</span>,
        }}
      >
        {content}
      </Markdown>
    </div>
  );
}
