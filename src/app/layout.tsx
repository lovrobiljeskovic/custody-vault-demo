import type { ReactNode } from "react";
import { Archivo, IBM_Plex_Mono } from "next/font/google";
import { Providers } from "@/app/provider";
import "./globals.css";
import { cn } from "@/lib/utils";

const text = Archivo({ subsets: ["latin"], variable: "--font-sans", axes: ["wdth"] });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono" });

export const metadata = {
  title: "Confidential yield for custody clients",
  description:
    "A custodian's client portal for Zama confidential vaults on Sepolia, with a replay of a real deposit and withdrawal: who sends each transaction, who is granted access, and who can decrypt.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={cn(text.variable, mono.variable, "font-sans")}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
