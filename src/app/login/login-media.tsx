import Image from "next/image";
import styles from "./login.module.css";

export function LoginMedia() {
  return (
    <div className={styles.media}>
      <Image
        className={styles.youtubeArt}
        src="/login/social-ascii.webp"
        alt="Logos de YouTube, Instagram y TikTok en arte ASCII"
        width={640}
        height={406}
        loading="eager"
        unoptimized
      />
    </div>
  );
}
