import type { Metadata } from "next";
import Shell from "@/components/dashboard/Shell";
import "./globals.css";
export const metadata: Metadata = {
  title: "ბურთის პროგნოზი | AI Ball Predictor",
  description:
    "ფეხბურთისა და რაგბის ფოტოების ლოკალური ანალიზი — მზერის ხაზები და ბურთის შესაძლო ცენტრი.",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ka">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
