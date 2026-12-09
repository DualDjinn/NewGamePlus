import type { ReactNode } from "react";

export interface IconProps {
  size?: number;
  className?: string;
}

function Icon({
  children,
  className,
  size = 18,
}: {
  children: ReactNode;
  className?: string;
  size?: number;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function HomeIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </Icon>
  );
}

export function LibraryIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M16 6l4 14" />
      <path d="M12 6v14" />
      <path d="M8 8v12" />
      <path d="M4 4v16" />
    </Icon>
  );
}

export function HeartIcon({ size, className, filled = false }: IconProps & { filled?: boolean } = {}) {
  return (
    <Icon size={size} className={className ?? "icon-heart"}>
      <path
        d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"
        fill={filled ? "currentColor" : "none"}
      />
    </Icon>
  );
}

export function GearIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </Icon>
  );
}

export function BookIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </Icon>
  );
}

export function TagIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.83z" />
      <circle cx="7" cy="7" r="1" fill="currentColor" />
    </Icon>
  );
}

export function MenuIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <line x1="3" y1="6" x2="21" y2="6" />
      <line x1="3" y1="12" x2="21" y2="12" />
      <line x1="3" y1="18" x2="21" y2="18" />
    </Icon>
  );
}

export function TrophyIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
      <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
      <path d="M4 22h16" />
      <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
      <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
    </Icon>
  );
}

export function SearchIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </Icon>
  );
}

export function CloseIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </Icon>
  );
}

export function CastIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <line x1="2" y1="20" x2="2.01" y2="20" />
      <path d="M5 20a5 5 0 0 0-5-5" />
      <path d="M8 20a8 8 0 0 0-8-8" />
      <path d="M2 12V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6" />
    </Icon>
  );
}

export function MaximizeIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
    </Icon>
  );
}

export function MinimizeIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M16 21v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
    </Icon>
  );
}

export function FolderIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
    </Icon>
  );
}

export function FolderPlusIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
      <line x1="12" y1="11" x2="12" y2="17" />
      <line x1="9" y1="14" x2="15" y2="14" />
    </Icon>
  );
}

export function TrashIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </Icon>
  );
}

export function FolderOpenIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M2 19a2 2 0 0 0 2 2h16a2 2 0 0 0 1.9-1.4l2-7A1 1 0 0 0 22.9 11H6.5a2 2 0 0 0-1.9 1.4L2 19Z" />
      <path d="M2 19V5a2 2 0 0 1 2-2h4.6a2 2 0 0 1 1.6.8l1.2 1.6A2 2 0 0 0 13 6h6a2 2 0 0 1 2 2v3" />
    </Icon>
  );
}

export function PaletteIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="8" cy="9" r="1.2" fill="currentColor" />
      <circle cx="12" cy="7" r="1.2" fill="currentColor" />
      <circle cx="16" cy="9" r="1.2" fill="currentColor" />
      <circle cx="9" cy="14" r="1.2" fill="currentColor" />
    </Icon>
  );
}

export function ImageIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="8.5" cy="10.5" r="1.5" fill="currentColor" />
      <path d="M3 17l5-5 4 4 3-3 6 6" />
    </Icon>
  );
}

export function VolumeIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M11 5L6 9H3v6h3l5 4V5z" />
      <path d="M15.5 8.5a4.5 4.5 0 0 1 0 7" />
      <path d="M18 6a8 8 0 0 1 0 12" />
    </Icon>
  );
}

export function GamepadIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <rect x="2" y="6" width="20" height="12" rx="4" />
      <path d="M6 12h4m-2-2v4m9-3h.01m2 2h.01" />
    </Icon>
  );
}

export function CpuIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <rect x="7" y="7" width="10" height="10" rx="1" />
      <path d="M9 1v3m6-3v3M9 20v3m6-3v3M1 9h3m-3 6h3M20 9h3m-3 6h3" />
    </Icon>
  );
}

export function GlobeIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </Icon>
  );
}

export function UserIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
    </Icon>
  );
}

export function WrenchIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.1 2.1-2.8-2.8 2.1-2.1z" />
    </Icon>
  );
}

export function PlayIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <polygon points="6 4 20 12 6 20 6 4" fill="currentColor" />
    </Icon>
  );
}

export function CheckIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <polyline points="20 6 9 17 4 12" />
    </Icon>
  );
}

export function CheckCircleIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <circle cx="12" cy="12" r="10" />
      <polyline points="9 12 11 14 15 10" />
    </Icon>
  );
}

export function XCircleIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <circle cx="12" cy="12" r="10" />
      <line x1="15" y1="9" x2="9" y2="15" />
      <line x1="9" y1="9" x2="15" y2="15" />
    </Icon>
  );
}

export function SendIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <line x1="22" y1="2" x2="11" y2="13" />
      <polygon points="22 2 15 22 11 13 2 9 22 2" />
    </Icon>
  );
}

export function ChevronDownIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <polyline points="6 9 12 15 18 9" />
    </Icon>
  );
}

export function ChevronLeftIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <polyline points="15 18 9 12 15 6" />
    </Icon>
  );
}

export function ChevronRightIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <polyline points="9 18 15 12 9 6" />
    </Icon>
  );
}

export function ArrowRightIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="12 5 19 12 12 19" />
    </Icon>
  );
}

export function LockIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </Icon>
  );
}

export function SaveIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
      <polyline points="17 21 17 13 7 13 7 21" />
      <polyline points="7 3 7 8 15 8" />
    </Icon>
  );
}

export function EditIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
    </Icon>
  );
}

export function AlertTriangleIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </Icon>
  );
}

export function InfoIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </Icon>
  );
}

export function LightbulbIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M9 18h6" />
      <path d="M10 22h4" />
      <path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z" />
    </Icon>
  );
}

export function WifiIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M5 12.55a11 11 0 0 1 14.08 0" />
      <path d="M1.42 9a16 16 0 0 1 21.16 0" />
      <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
      <line x1="12" y1="20" x2="12.01" y2="20" />
    </Icon>
  );
}

export function ZapIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" fill="currentColor" />
    </Icon>
  );
}

export function BuildingIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <rect x="4" y="2" width="16" height="20" rx="2" />
      <path d="M9 22v-4h6v4" />
      <path d="M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01" />
    </Icon>
  );
}

export function MusicNoteIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <path d="M9 18V5l12-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="16" r="3" />
    </Icon>
  );
}

export function MoreHorizontalIcon({ size, className }: IconProps = {}) {
  return (
    <Icon size={size} className={className}>
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </Icon>
  );
}
