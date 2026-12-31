import React from 'react';
import { parseTextLinks } from '../utils/textLinks';

interface LinkifiedTextProps {
  text: string;
}

export const LinkifiedText: React.FC<LinkifiedTextProps> = ({ text }) => {
  const segments = parseTextLinks(text);

  return (
    <>
      {segments.map((segment, index) =>
        segment.type === 'link' ? (
          <a
            key={`${index}-${segment.href}`}
            href={segment.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sky-700 dark:text-sky-400 underline underline-offset-2 hover:text-sky-900 dark:hover:text-sky-300 break-all"
          >
            {segment.value}
          </a>
        ) : (
          <React.Fragment key={index}>{segment.value}</React.Fragment>
        )
      )}
    </>
  );
};
