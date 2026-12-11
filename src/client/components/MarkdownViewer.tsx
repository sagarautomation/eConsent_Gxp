import type { ReactNode } from 'react';

function renderInlineBold(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function MarkdownViewer({ content }: { content: string }) {
  const lines = content.split('\n');
  const elements: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyPrefix: string) => {
    if (listItems.length === 0) return;
    elements.push(
      <ul key={`${keyPrefix}-list`} className="list-disc pl-6 space-y-1.5 text-slate-700 leading-relaxed my-2">
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInlineBold(item)}</li>
        ))}
      </ul>
    );
    listItems = [];
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(`empty-${index}`);
      return;
    }

    if (line.startsWith('# ')) {
      flushList(`h1-${index}`);
      elements.push(
        <h2 key={index} className="text-xl font-bold text-slate-900 mt-4 mb-2 first:mt-0">
          {renderInlineBold(line.slice(2))}
        </h2>
      );
      return;
    }

    if (line.startsWith('## ')) {
      flushList(`h2-${index}`);
      elements.push(
        <h3 key={index} className="text-base font-semibold text-slate-900 mt-5 mb-1.5 border-b border-slate-200 pb-1">
          {renderInlineBold(line.slice(3))}
        </h3>
      );
      return;
    }

    if (line.startsWith('### ')) {
      flushList(`h3-${index}`);
      elements.push(
        <h4 key={index} className="text-sm font-semibold text-slate-800 mt-3 mb-1">
          {renderInlineBold(line.slice(4))}
        </h4>
      );
      return;
    }

    if (line.startsWith('- ') || line.startsWith('* ')) {
      listItems.push(line.slice(2));
      return;
    }

    flushList(`p-${index}`);
    elements.push(
      <p key={index} className="text-sm text-slate-700 leading-relaxed my-2">
        {renderInlineBold(line)}
      </p>
    );
  });

  flushList('end');

  return <div className="space-y-1">{elements}</div>;
}
