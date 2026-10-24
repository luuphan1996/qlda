import { useMemo } from "react";
import { tokenize } from "./text";

export function RichText({
  body,
  names,
  meName,
  onTag,
}: {
  body: string;
  names: string[];
  meName?: string;
  onTag?: (tag: string) => void;
}) {
  const tokens = useMemo(() => tokenize(body, names), [body, names]);
  return (
    <>
      {tokens.map((token, index) => {
        switch (token.type) {
          case "bold":
            return <strong key={index}>{token.value}</strong>;
          case "italic":
            return <em key={index}>{token.value}</em>;
          case "code":
            return <code key={index}>{token.value}</code>;
          case "codeblock":
            return (
              <pre key={index}>
                <code>{token.value}</code>
              </pre>
            );
          case "link":
            return (
              <a
                key={index}
                href={token.value}
                target="_blank"
                rel="noopener noreferrer"
              >
                {token.value}
              </a>
            );
          case "mention":
            return (
              <span
                key={index}
                className={`wc-mention${token.value === meName ? " is-me" : ""}`}
              >
                @{token.value}
              </span>
            );
          case "hashtag":
            return (
              <button
                key={index}
                type="button"
                className="wc-hashtag"
                title={`Lọc tin có #${token.value}`}
                onClick={() => onTag?.(token.value)}
              >
                #{token.value}
              </button>
            );
          default:
            return <span key={index}>{token.value}</span>;
        }
      })}
    </>
  );
}
