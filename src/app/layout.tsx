import type { ReactNode } from "react";
import { Archivo, IBM_Plex_Mono } from "next/font/google";
import { Providers } from "@/providers";
import "./globals.css";
import { cn } from "@/lib/utils";

const text = Archivo({ subsets: ["latin"], variable: "--font-sans", axes: ["wdth"] });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono" });

export const metadata = {
  title: "Confidential vault custody desk",
  description:
    "A custodian's deposit and withdrawal through a Zama confidential vault on Sepolia: who sends each transaction, who is granted access, and who can decrypt.",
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
