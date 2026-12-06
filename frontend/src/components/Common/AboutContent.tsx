import {
  BarChart3,
  ClipboardList,
  CreditCard,
  FileText,
  GraduationCap,
  HardDrive,
  History,
  LogIn,
  type LucideIcon,
  Printer,
  Search,
  ShieldCheck,
  Users,
} from "lucide-react"
import type { ReactNode } from "react"

import { SITE } from "@/config/site"
import { cn } from "@/lib/utils"

/**
 * The body of the "About this system" popup (opened from the sign-in page). Plain information:
 * nothing here reads the database or needs a sign-in. Shown inside `InfoDialog` (InfoDialogs.tsx).
 */

const eyebrow = "text-xs font-semibold uppercase tracking-[0.14em] text-brand"

function IconTile({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand"
    >
      <Icon className="size-5" />
    </span>
  )
}

function Card({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn("rounded-2xl border bg-card p-5 sm:p-6", className)}>
      {children}
    </section>
  )
}

const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: Users,
    title: "Resident records",
    text: "One record per resident, with search and import of the barangay's existing masterlist.",
  },
  {
    icon: FileText,
    title: "Document issuance",
    text: "Clearances and certificates prepared and printed on the office's own forms.",
  },
  {
    icon: CreditCard,
    title: "Barangay IDs",
    text: "New, renewal and replacement cards, with the resident's photo.",
  },
  {
    icon: BarChart3,
    title: "Summaries and reports",
    text: "What was issued, what is about to expire, and reports for the barangay officials.",
  },
  {
    icon: History,
    title: "Activity history",
    text: "Issuing, corrections and account changes are kept with a name and a time.",
  },
  {
    icon: HardDrive,
    title: "Kept in the office",
    text: "Runs on an office computer with regular backups. No internet needed.",
  },
]

const STEPS: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: LogIn,
    title: "Sign in",
    text: "With the account the System Administrator made for you.",
  },
  {
    icon: Search,
    title: "Find the resident",
    text: "Search the records, or add the resident once.",
  },
  {
    icon: ClipboardList,
    title: "Prepare the document",
    text: "Choose the document, check the details and issue it.",
  },
  {
    icon: Printer,
    title: "Print it",
    text: "On the barangay's pre-printed form. A reprint keeps the same number.",
  },
  {
    icon: ShieldCheck,
    title: "Review",
    text: "Check the history, upcoming expiries and reports.",
  },
]

const DOCUMENTS = [
  "Barangay Clearance",
  "Franchise Clearance",
  "Electrical and Water Clearance",
  "Certification of Residency",
  "Certificate of Indigency",
  "Assistance Certification",
  "First-Time Jobseeker",
  "Barangay ID",
]

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  )
}

export function AboutContent() {
  return (
    <div className="space-y-5" data-testid="about-content">
      {/* Banner */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-primary to-primary/80 px-6 py-8 text-primary-foreground sm:px-9 sm:py-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-20 size-72 rounded-full border border-primary-foreground/10"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-4 top-10 size-56 rounded-full border border-primary-foreground/10"
        />
        <div className="relative max-w-2xl space-y-3">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] opacity-70">
            About the system
          </p>
          <h3 className="text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
            Every barangay record and document in one secure place.
          </h3>
          <p className="text-sm leading-6 opacity-90 sm:text-base sm:leading-7">
            A records and document issuance system for {SITE.brandName},{" "}
            {SITE.location}. It replaces retyping the same resident details on
            every form with one record that is filled in once and reused.
          </p>
        </div>
      </section>

      {/* The system, and the project behind it */}
      <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
        <Card>
          <p className={eyebrow}>Our system</p>
          <h3 className="mt-1 text-xl font-semibold leading-snug">
            Barangay Mayondon Issuance and Records Management System (BMIRMS)
          </h3>
          <p className="mt-3 text-muted-foreground">
            BMIRMS is a staff-only system for the barangay office. It keeps
            resident records, prepares and prints documents, and keeps a history
            of everything issued, so the same work is not done twice.
          </p>
          <div className="my-5 h-px bg-border" />
          <ul className="grid gap-x-5 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">
            {FEATURES.map((feature) => (
              <li key={feature.title} className="space-y-2">
                <IconTile icon={feature.icon} />
                <p className="font-semibold">{feature.title}</p>
                <p className="text-sm text-muted-foreground">{feature.text}</p>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="bg-muted/40">
          <IconTile icon={GraduationCap} />
          <p className={cn(eyebrow, "mt-4")}>University extension service</p>
          <h3 className="mt-1 text-xl font-semibold">Project KOMUNITECH</h3>
          <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-brand/90">
            Technology for stronger communities and better services
          </p>
          <p className="mt-3 text-muted-foreground">
            This system was developed through Project KOMUNITECH, an extension
            project of the Laguna State Polytechnic University – Los Baños
            Campus, College of Arts and Sciences, as part of the University's
            commitment to serving local communities through technology.
          </p>
          <p className="mt-4 flex items-start gap-3 rounded-lg bg-brand/10 px-3 py-2.5 text-sm">
            <Users aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>
              Developed in partnership with Barangay Mayondon, Los Baños,
              Laguna.
            </span>
          </p>
        </Card>
      </div>

      {/* How it works */}
      <Card>
        <p className={eyebrow}>How it works</p>
        <h3 className="mt-1 text-xl font-semibold">
          From a resident's request to a printed document
        </h3>
        <ol className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex gap-3 lg:flex-col">
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground"
              >
                {index + 1}
              </span>
              <div className="space-y-0.5">
                <p className="font-semibold">{step.title}</p>
                <p className="text-sm text-muted-foreground">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </Card>

      {/* Documents */}
      <Card>
        <p className={eyebrow}>What it can prepare</p>
        <h3 className="mt-1 text-xl font-semibold">
          Documents the system can prepare
        </h3>
        <ul className="mt-4 flex flex-wrap gap-2">
          {DOCUMENTS.map((name) => (
            <li
              key={name}
              className="rounded-full border bg-muted/50 px-3 py-1 text-sm font-medium"
            >
              {name}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-muted-foreground">
          Each one is kept in the history with its issue date, and an expiry
          date where the document has one.
        </p>
      </Card>

      {/* Users and protection */}
      <div className="grid gap-5 md:grid-cols-2">
        <Card>
          <p className={eyebrow}>Who can use it</p>
          <h3 className="mt-1 text-xl font-semibold">
            Barangay office personnel
          </h3>
          <p className="mt-3 text-muted-foreground">
            Accounts are created by the System Administrator. There is no public
            sign-up, and residents do not sign in.
          </p>
          <div className="mt-4 grid gap-2">
            <div className="rounded-lg border px-3 py-2.5">
              <p className="font-semibold">Staff</p>
              <p className="text-sm text-muted-foreground">
                Work with resident records, issuances and their own activity.
              </p>
            </div>
            <div className="rounded-lg border px-3 py-2.5">
              <p className="font-semibold">System Administrator</p>
              <p className="text-sm text-muted-foreground">
                Also manages user accounts, officials, reports and backups.
              </p>
            </div>
          </div>
        </Card>

        <Card>
          <p className={eyebrow}>Data protection</p>
          <h3 className="mt-1 text-xl font-semibold">
            Your records are protected
          </h3>
          <div className="mt-3">
            <Bullets
              items={[
                "Every sign-in needs an email and a password. Do not share yours.",
                "A computer left alone is signed out after 30 minutes.",
                "Issuing, corrections and account changes are recorded with your name and the time.",
                "Issued documents are not edited directly. Corrections are made with a reason and kept in the history.",
                "Handled under the Data Privacy Act of 2012 (Republic Act No. 10173).",
              ]}
            />
          </div>
        </Card>
      </div>

      {/* Where it runs, and what it is not */}
      <div className="grid gap-5 md:grid-cols-2">
        <Card>
          <p className={eyebrow}>Where the data lives</p>
          <h3 className="mt-1 text-xl font-semibold">
            Inside the barangay office
          </h3>
          <p className="mt-3 text-muted-foreground">
            The system runs on a computer in the barangay office and is opened
            from other office computers over the local network. It does not need
            the internet. Resident information and photos stay in the office and
            are not uploaded online.
          </p>
        </Card>

        <Card>
          <p className={eyebrow}>Good to know</p>
          <h3 className="mt-1 text-xl font-semibold">What it does not do</h3>
          <div className="mt-3">
            <Bullets
              items={[
                "It is not a public website: no online applications or payments.",
                "It does not sign or stamp documents. The Punong Barangay's signature and the dry seal stay manual.",
                "It is a separate system and is not connected to LGUSS-BIMS.",
                "It does not replace documents issued by other agencies.",
              ]}
            />
          </div>
        </Card>
      </div>

      <p className="px-1 text-sm text-muted-foreground">
        Built for {SITE.brandName} by students of {SITE.developedBy}. See the Dev
        Note, the Terms of Use and the Privacy Policy at the bottom of the page.
      </p>
    </div>
  )
}
