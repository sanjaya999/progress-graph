import { ArrowUpRight, Check, Compass, Download, ScanQrCode, Share, Smartphone, SquarePlus, SquareTerminal } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { CopyLinkButton, GuideHeader } from '@/components/ios/guide-controls';
import {
  AppStoreArt,
  CameraArt,
  HomeScreenArt,
  SafariAddressArt,
  SafariToolbarArt,
  ShareSheetArt,
  TerminalArt,
} from '@/components/ios/step-art';

export const metadata: Metadata = {
  title: 'Install on iOS',
  description: 'Add Progress Graph to your iPhone or iPad Home Screen in 30 seconds.',
};

const APP_URL = 'https://progress-graph.vercel.app';
const IOS_DOC_URL = 'https://github.com/sanjaya999/progress-graph/blob/main/docs/IOS_GUIDE.md';
const RELEASES_URL = 'https://github.com/sanjaya999/progress-graph/releases/latest';

interface GuideStep {
  icon: LucideIcon;
  title: ReactNode;
  body?: ReactNode;
  art: ReactNode;
}

const SAFARI_STEPS: GuideStep[] = [
  {
    icon: Compass,
    title: <>Open <span className="font-semibold">progress-graph.vercel.app</span> in Safari</>,
    body: 'Use Safari on your iPhone or iPad. Chrome on iOS does not install full-screen web apps properly.',
    art: <SafariAddressArt />,
  },
  {
    icon: Share,
    title: <>Tap the <span className="font-semibold">Share</span> icon</>,
    body: 'The square with an up arrow, at the bottom of Safari.',
    art: <SafariToolbarArt />,
  },
  {
    icon: SquarePlus,
    title: <>Scroll down and tap <span className="font-semibold">Add to Home Screen</span></>,
    art: <ShareSheetArt />,
  },
  {
    icon: Smartphone,
    title: <>Tap <span className="font-semibold">Add</span></>,
    body: 'Progress Graph now opens full-screen from your Home Screen, with the bottom tab bar, dark and light mode, Collections, Gym, Nutrition and live cloud sync.',
    art: <HomeScreenArt />,
  },
];

const EXPO_STEPS: GuideStep[] = [
  {
    icon: Download,
    title: <>Install <span className="font-semibold">Expo Go</span> from the App Store</>,
    body: 'Free. It runs the native Progress Graph app straight from your computer.',
    art: <AppStoreArt />,
  },
  {
    icon: SquareTerminal,
    title: <>Run <Code>pnpm dev:mobile</Code> on your computer</>,
    body: (
      <>
        From the repository root, after <Code>pnpm install</Code>. Keep your iPhone on the same Wi-Fi. On a different network, run{' '}
        <Code>pnpm --filter @progress-graph/mobile exec expo start --tunnel</Code> instead.
      </>
    ),
    art: <TerminalArt />,
  },
  {
    icon: ScanQrCode,
    title: <>Scan the QR code with the iPhone <span className="font-semibold">Camera</span></>,
    body: 'Tap Open in Expo Go, then sign in. Your data syncs with the web and Android apps.',
    art: <CameraArt />,
  },
];

const WORKS_ON_IOS = [
  'Weighted Progress & Momentum graphs',
  'Collections & streaks',
  'Multi-angle analytics',
  'Gym tracker (kg / lb, 76 machines)',
  'Nutrition & body weight',
  'Dark & light mode',
  'Real-time sync with Android and web',
];

function Code({ children }: { children: ReactNode }) {
  return <code className="break-words rounded-md bg-subtle px-1.5 py-0.5 font-mono text-[13px] text-ink">{children}</code>;
}

function OptionHeader({ index, title, meta, id }: { index: number; title: string; meta: string; id: string }) {
  return (
    <div>
      <p className="num text-[13px] font-semibold text-ink-2">Option {index}</p>
      <h2 id={id} className="mt-1 text-[24px] font-bold leading-tight tracking-[-0.02em]">{title}</h2>
      <p className="mt-1 text-sm text-ink-2">{meta}</p>
    </div>
  );
}

function StepList({ steps }: { steps: GuideStep[] }) {
  return (
    <ol className="mt-6 border-b border-line">
      {steps.map(({ icon: Icon, title, body, art }, index) => (
        <li key={index} className="grid gap-5 border-t border-line py-6 md:grid-cols-[minmax(0,1fr)_300px] md:items-center md:gap-10">
          <div className="flex gap-4">
            <span className="num flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-[13px] font-bold text-primary-ink">
              {index + 1}
            </span>
            <div className="min-w-0 pt-1">
              <p className="flex items-start gap-2 text-[16px] leading-snug text-ink">
                <Icon className="mt-0.5 size-[18px] shrink-0 text-ink-2" aria-hidden />
                <span>{title}</span>
              </p>
              {body ? <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{body}</p> : null}
            </div>
          </div>
          <div className="pl-12 md:pl-0">{art}</div>
        </li>
      ))}
    </ol>
  );
}

function ExternalRow({ href, title, body }: { href: string; title: string; body: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center gap-4 py-4 transition-colors hover:bg-hover"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold text-ink">{title}</span>
        <span className="block text-[13px] text-ink-2">{body}</span>
      </span>
      <ArrowUpRight className="size-5 shrink-0 text-ink-2" aria-hidden />
    </a>
  );
}

export default function IosGuidePage() {
  return (
    <div className="min-h-dvh bg-canvas">
      <GuideHeader />
      <main className="mx-auto flex w-full max-w-[880px] flex-col gap-14 px-4 pb-[calc(64px+env(safe-area-inset-bottom))] pt-8 sm:px-6 md:pt-12">
        <section aria-labelledby="ios-title">
          <p className="text-[13px] font-semibold text-ink-2">iPhone & iPad</p>
          <h1 id="ios-title" className="mt-1 text-[32px] font-bold leading-tight tracking-[-0.03em] md:text-[40px]">
            Install Progress Graph on iOS
          </h1>
          <p className="mt-2 max-w-[560px] text-[15px] leading-relaxed text-ink-2">
            Reading this on a computer? Copy the link and open it in Safari on your iPhone.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <span className="rounded-full border border-line px-3.5 py-1.5 text-sm font-medium text-ink">progress-graph.vercel.app</span>
            <CopyLinkButton url={APP_URL} />
          </div>
        </section>

        <section aria-labelledby="option-safari">
          <OptionHeader index={1} id="option-safari" title="Add to Home Screen with Safari" meta="Recommended · 30 seconds · Works right now" />
          <StepList steps={SAFARI_STEPS} />
        </section>

        <section aria-labelledby="option-expo">
          <OptionHeader index={2} id="option-expo" title="Native app with Expo Go" meta="Free · For developers and testers" />
          <StepList steps={EXPO_STEPS} />
        </section>

        <section aria-labelledby="option-ipa">
          <OptionHeader index={3} id="option-ipa" title="Standalone .ipa" meta="TestFlight or AltStore" />
          <p className="mt-4 max-w-[640px] text-sm leading-relaxed text-ink-2">
            Apple does not allow sideloading like Android APKs. A permanent install goes through TestFlight (Apple Developer account)
            or an unsigned .ipa from GitHub Actions installed with AltStore or SideStore.
          </p>
          <div className="mt-4 divide-y divide-line border-y border-line">
            <ExternalRow href={IOS_DOC_URL} title="iOS build guide" body="TestFlight, EAS and AltStore steps on GitHub" />
            <ExternalRow href={RELEASES_URL} title="Android APK releases" body="Latest signed APK on GitHub Releases" />
          </div>
        </section>

        <section aria-labelledby="ios-works">
          <h2 id="ios-works" className="text-[22px] font-bold leading-tight tracking-[-0.02em]">What works in the iOS web app</h2>
          <ul className="mt-4 grid border-t border-line sm:grid-cols-2 sm:gap-x-10">
            {WORKS_ON_IOS.map((item) => (
              <li key={item} className="flex items-center gap-3 border-b border-line py-3.5 text-[15px]">
                <Check className="size-[18px] shrink-0 text-done" aria-hidden />
                {item}
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
