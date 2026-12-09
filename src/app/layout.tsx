import type { Metadata } from "next";
import { JetBrains_Mono, Space_Grotesk } from "next/font/google";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-space-grotesk",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "QuickCode — Hotmail/Outlook OTP & Mail.tm OTP",
  description:
    "Trung tâm xử lý mã tương lai: lấy Hotmail/Outlook OTP code và đọc OTP Mail.tm hàng loạt, kết quả giữ đúng thứ tự.",
  openGraph: {
    title: "QuickCode",
    description:
      "Xử lý Hotmail/Outlook OTP và OTP Mail.tm hàng loạt trong một bảng điều khiển thống nhất.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="vi"
      className={`dark ${spaceGrotesk.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen bg-background text-foreground antialiased">
        {children}
      </body>
    </html>
  );
}
