import Link from "next/link";
import { FiArrowUpRight } from "react-icons/fi";
import styles from "./public-footer.module.css";

type PublicFooterProps = {
  onLegal: (page: "privacy" | "terms") => void;
  agentLoggedIn: boolean;
  bpoLoggedIn?: boolean;
  authLoading: boolean;
};

export function PublicFooter({ onLegal, agentLoggedIn, bpoLoggedIn = false, authLoading }: PublicFooterProps) {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <div className={styles.main}>
          <div className={styles.brand}>
            <Link href="/" className={styles.logo}>
              <img src="/logomax-gradient.png" width="170" height="76" alt="AI We Connect"  title="" />
            </Link>
            <p>Better conversations.<br />More connected teams.</p>
            <span className={styles.description}>Your people, calls and insights. One workspace.</span>
          </div>
          <nav className={styles.group} aria-label="Footer platform navigation">
            <h2>Platform</h2>
            <a href="#platform">Overview</a>
            <a href="#workflow">How it works</a>
            <a href="#security-overview">Security</a>
            <a href="#about">About us</a>
          </nav>
          <nav className={styles.group} aria-label="Footer workspace navigation">
            <h2>Your workspace</h2>
            {authLoading ? <div className={styles.workspaceLoading} aria-busy="true"><i /><i /><i /></div> : <>{agentLoggedIn ? <Link href="/agent">Go to Agent workspace</Link> : <Link href="/login">Agent login</Link>}{bpoLoggedIn ? <Link href="/bpo">BPO workspace</Link> : <Link href="/bpo/login">BPO login</Link>}<a href="#bpo">BPO operations</a>{!agentLoggedIn && <Link href="/register" className={styles.create}>Create an account <FiArrowUpRight aria-hidden="true" /></Link>}</>}
          </nav>
        </div>
        <div className={styles.bottom}>
          <p>© 2026 AI We Connect. All rights reserved.</p>
          <div className={styles.legal}>
            <button type="button" onClick={() => onLegal("privacy")}>Privacy Policy</button>
            <button type="button" onClick={() => onLegal("terms")}>Terms &amp; Conditions</button>
          </div>
          <p className={styles.credit}>Developed by <span className={styles.creditLink}><a href="https://maazenix.com" target="_blank" rel="noopener noreferrer">MAAZenix <FiArrowUpRight aria-hidden="true" /></a><span className={styles.preview} role="tooltip"><span className={styles.previewImage}><img src="https://maazenix.com/opengraph-image" alt="MAAZenix website preview" /></span><b>MAAZenix</b><small>Digital products, design &amp; technology.</small><em>Visit maazenix.com ↗</em></span></span></p>
        </div>
      </div>
    </footer>
  );
}



