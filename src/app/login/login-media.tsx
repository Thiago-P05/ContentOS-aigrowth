import Image from "next/image";
import styles from "./login.module.css";

export function LoginMedia() {
  return (
    <div className={styles.media}>
      <Image
        className={styles.youtubeArt}
        src="/login/youtube-ascii.gif"
        alt="Logos animados de YouTube, Instagram y TikTok en arte ASCII"
        width={900}
        height={570}
        unoptimized
      />
    </div>
  );
}
