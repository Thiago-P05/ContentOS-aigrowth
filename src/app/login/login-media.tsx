"use client";

import Image from "next/image";
import { useState } from "react";
import styles from "./login.module.css";

export function LoginMedia() {
  const [showAnimation, setShowAnimation] = useState(false);

  return (
    <div className={styles.media}>
      {showAnimation ? (
        <video
          className={styles.youtubeArt}
          aria-label="Animación de los logos de YouTube, Instagram y TikTok en arte ASCII"
          width={900}
          height={570}
          poster="/login/youtube-ascii.webp"
          preload="none"
          controls
          playsInline
          loop
        >
          <source src="/login/youtube-ascii.webm" type="video/webm" />
          Tu navegador no admite la reproducción de esta animación.
        </video>
      ) : (
        <Image
          className={styles.youtubeArt}
          src="/login/youtube-ascii.webp"
          alt="Logo de YouTube en arte ASCII"
          width={900}
          height={570}
          unoptimized
        />
      )}
      <button
        className={styles.mediaButton}
        type="button"
        onClick={() => setShowAnimation((current) => !current)}
      >
        {showAnimation ? "Volver a imagen fija" : "Cargar animación"}
      </button>
    </div>
  );
}
