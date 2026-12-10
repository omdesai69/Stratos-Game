import React from 'react';

export const StratosEmblem: React.FC<{ className?: string }> = ({ className = 'w-12 h-12' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    {/* Outer stealth delta wing frame */}
    <path
      d="M32 3L60 49L45.5 49L32 26.5L18.5 49L4 49L32 3Z"
      fill="#08101E"
      stroke="#CBD5E1"
      strokeWidth="2.2"
      strokeLinejoin="miter"
    />
    {/* Sculpted twin-fuselage aerospace chevron */}
    <path
      d="M32 13.5L47 45H37.2L32 35.2L26.8 45H17L32 13.5Z"
      fill="#F8FAFC"
    />
    {/* Precision sky-cyan spine accent */}
    <path d="M30.5 22H33.5L32.8 33H31.2L30.5 22Z" fill="#38BDF8" />
    {/* Horizon amber afterburner bar */}
    <path d="M21 53.5H43L39.5 59H24.5L21 53.5Z" fill="#F59E0B" />
  </svg>
);

export const LaunchArrowIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
    <path
      d="M4 10H15.5M15.5 10L10.5 5M15.5 10L10.5 15"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="square"
    />
  </svg>
);

export const HullIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 2L20 6V12.5C20 17.2 16.5 20.6 12 22C7.5 20.6 4 17.2 4 12.5V6L12 2Z"
      fill="#0F172A"
      stroke="#94A3B8"
      strokeWidth="1.8"
    />
    <path d="M12 7V15M8.5 11H15.5" stroke="#34D399" strokeWidth="2.2" strokeLinecap="square" />
  </svg>
);

export const ShieldIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <polygon
      points="12,2 21,7 21,17 12,22 3,17 3,7"
      fill="#0F172A"
      stroke="#38BDF8"
      strokeWidth="1.8"
    />
    <polygon points="12,6.5 17,9.5 17,14.5 12,17.5 7,14.5 7,9.5" fill="#38BDF8" fillOpacity="0.4" />
  </svg>
);

export const EmpIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="9" fill="#0F172A" stroke="#F59E0B" strokeWidth="1.8" />
    <path d="M13 6L8.5 12.5H12L11 18L15.5 11.5H12L13 6Z" fill="#F59E0B" />
  </svg>
);

export const RollIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M4 12A8 8 0 1 1 7.2 18.4"
      stroke="#E2E8F0"
      strokeWidth="2"
      strokeLinecap="square"
    />
    <path d="M4 17V12H9" stroke="#38BDF8" strokeWidth="2" strokeLinecap="square" />
  </svg>
);

export const PauseIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" />
    <rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" />
  </svg>
);

export const VolumeIcon: React.FC<{ muted: boolean; className?: string }> = ({
  muted,
  className = 'w-5 h-5',
}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M4 9.5H8L13 5V19L8 14.5H4V9.5Z"
      fill="currentColor"
    />
    {muted ? (
      <path d="M16.5 9L21 15M21 9L16.5 15" stroke="#F43F5E" strokeWidth="2.2" strokeLinecap="round" />
    ) : (
      <>
        <path d="M16.5 8.5C17.8 9.6 18.5 10.8 18.5 12C18.5 13.2 17.8 14.4 16.5 15.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path d="M19 6C21 7.7 22 9.7 22 12C22 14.3 21 16.3 19 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeOpacity="0.65" />
      </>
    )}
  </svg>
);
