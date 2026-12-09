import type { SVGProps } from "react";

export type NavigationIconProps = SVGProps<SVGSVGElement> & { size?: number };

// One ink, open counters, and a shared 24-unit drawing grid. No background fills:
// the cutouts remain transparent on both selected and unselected navigation.
function NavigationGlyph({ size = 20, children, ...props }: NavigationIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export function TodayMark(props: NavigationIconProps) {
  return (
    <NavigationGlyph {...props}>
      <path d="m12 3.25 9 7.5-1.25 1.5L18.5 11.2v8.05a1 1 0 0 1-1 1H14v-6.5h-4v6.5H6.5a1 1 0 0 1-1-1V11.2l-1.25 1.05L3 10.75l9-7.5Z" />
    </NavigationGlyph>
  );
}

export function CaseMark(props: NavigationIconProps) {
  return (
    <NavigationGlyph {...props}>
      <path fillRule="evenodd" d="M5 3h9v6h5v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 9v1.5h8V12H7Zm0 4v1.5h6V16H7Z" />
      <path d="M16 3.5 20.5 8H16V3.5Z" />
    </NavigationGlyph>
  );
}

export function LearnMark(props: NavigationIconProps) {
  return (
    <NavigationGlyph {...props}>
      <path d="M3 4.5h3.5c1.7 0 3.15.48 4.5 1.5v14c-1.35-1.02-2.8-1.5-4.5-1.5H3a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1Zm18 0h-3.5c-1.7 0-3.15.48-4.5 1.5v14c1.35-1.02 2.8-1.5 4.5-1.5H21a1 1 0 0 0 1-1v-12a1 1 0 0 0-1-1Z" />
    </NavigationGlyph>
  );
}

export function ProjectMark(props: NavigationIconProps) {
  return (
    <NavigationGlyph {...props}>
      <path fillRule="evenodd" d="M4 4h5.5l2 2H20a1 1 0 0 1 1 1v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm1 5v1.5h13V9H5Z" />
    </NavigationGlyph>
  );
}

export function WardMark(props: NavigationIconProps) {
  return (
    <NavigationGlyph {...props}>
      <path d="M3 5h2v10h15v-3h2v8h-2v-3H5v3H3V5Z" />
      <rect x="6.5" y="9" width="3.5" height="4.5" rx="1" />
      <path d="M11.5 8.5H18a2 2 0 0 1 2 2v3h-8.5v-5Z" />
    </NavigationGlyph>
  );
}

export function CalendarMark(props: NavigationIconProps) {
  return (
    <NavigationGlyph {...props}>
      <path fillRule="evenodd" d="M5 4h1.5v2.5h2V4h7v2.5h2V4H19a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm0 6v9h14v-9H5Z" />
      <rect x="7.5" y="12.5" width="4" height="4" rx=".5" />
    </NavigationGlyph>
  );
}

export function ReviewMark(props: NavigationIconProps) {
  return (
    <NavigationGlyph {...props}>
      <path fillRule="evenodd" d="M5 3h13a2 2 0 0 1 2 2v7h-3V8H7v7H3V5a2 2 0 0 1 2-2Zm2 2v1.5h10V5H7Z" />
      <path d="M8 14.5 4.5 18 8 21.5M5 18h11a4 4 0 0 0 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9 10h6v2H9z" />
    </NavigationGlyph>
  );
}

export function TodoMark(props: NavigationIconProps) {
  return (
    <NavigationGlyph {...props}>
      <path d="m3.5 6.5 2 2 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="12" y="6" width="9" height="2" rx=".5" />
      <path fillRule="evenodd" d="M3 13h6v6H3v-6Zm1.75 1.75v2.5h2.5v-2.5h-2.5Z" />
      <rect x="12" y="15" width="9" height="2" rx=".5" />
    </NavigationGlyph>
  );
}

export function SettingsMark(props: NavigationIconProps) {
  return (
    <NavigationGlyph {...props}>
      <path d="M3 6h4v2H3zM13 6h8v2h-8zM3 16h8v2H3zM17 16h4v2h-4z" />
      <rect x="8.5" y="3.5" width="3" height="7" rx="1" />
      <rect x="12.5" y="13.5" width="3" height="7" rx="1" />
    </NavigationGlyph>
  );
}

export function FullscreenMark({ fullscreen, ...props }: NavigationIconProps & { fullscreen: boolean }) {
  return (
    <NavigationGlyph {...props}>
      <path d={fullscreen
        ? "M7 3h2v6H3V7h4V3Zm8 0h2v4h4v2h-6V3ZM3 15h6v6H7v-4H3v-2Zm12 0h6v2h-4v4h-2v-6Z"
        : "M3 3h6v2H5v4H3V3Zm12 0h6v6h-2V5h-4V3ZM3 15h2v4h4v2H3v-6Zm16 0h2v6h-6v-2h4v-4Z"} />
    </NavigationGlyph>
  );
}

export function InboxMark(props: NavigationIconProps) {
  return (
    <NavigationGlyph {...props}>
      <path fillRule="evenodd" d="m5 5-3 9v5a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1v-5l-3-9H5Zm1.5 2-2.3 7h4.3l1 2h5l1-2h4.3l-2.3-7h-11Z" />
    </NavigationGlyph>
  );
}

export function SidebarMark({ collapsed, ...props }: NavigationIconProps & { collapsed: boolean }) {
  return (
    <NavigationGlyph {...props}>
      <path fillRule="evenodd" d="M4 3h16a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm5 2v14h11V5H9ZM4 5v14h3V5H4Z" />
      <path d={collapsed
        ? "m12.5 8.5 3.5 3.5-3.5 3.5-1.25-1.25L13.5 12l-2.25-2.25 1.25-1.25Z"
        : "m16.5 8.5-3.5 3.5 3.5 3.5 1.25-1.25L15.5 12l2.25-2.25-1.25-1.25Z"} />
    </NavigationGlyph>
  );
}

export function WorkspaceMark(props: NavigationIconProps) {
  return (
    <NavigationGlyph {...props}>
      <path fillRule="evenodd" d="M3 3h10.5C19 3 22 5.6 22 9.5S19 16 13.5 16H10v4h3v1.5H3V20h2.5V4.5H3V3Zm7 1.5v10h3c3.1 0 4.8-1.7 4.8-5s-1.7-5-4.8-5h-3Z" />
    </NavigationGlyph>
  );
}

export function PaletteMark(props: NavigationIconProps) {
  return (
    <NavigationGlyph {...props}>
      <path fillRule="evenodd" d="M12 2.5C6.75 2.5 2.5 6.75 2.5 12s4.25 9.5 9.5 9.5c.9 0 1.6-.72 1.6-1.62 0-.42-.17-.8-.42-1.08-.28-.28-.42-.63-.42-1.08 0-.9.72-1.6 1.6-1.6h1.92c2.92 0 5.32-2.4 5.32-5.32C21.6 6.35 17.3 2.5 12 2.5ZM6.5 10.75a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm2-4.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm5-1a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm4 3.75a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z" />
    </NavigationGlyph>
  );
}
