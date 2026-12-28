import { InfoIcon } from "./icons";

interface TitleTooltipProps {
  text: string;
}

/**
 * Subtle inline info icon with a styled hover/focus tooltip, used to replace
 * verbose descriptive subtitles under page and section titles.
 */
export function TitleTooltip({ text }: TitleTooltipProps) {
  if (!text) return null;
  return (
    <span className="title-tooltip-wrap" tabIndex={0} aria-label={text}>
      <InfoIcon size={14} className="title-tooltip-icon" />
      <span className="title-tooltip-bubble" role="tooltip">
        {text}
      </span>
    </span>
  );
}
