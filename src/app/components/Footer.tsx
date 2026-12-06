import { Instagram, Mail } from "lucide-react";
import { focusRingClass } from "../styles/shared";
import { PRIVACY_PATHS, useLanguage } from "../config/i18n";
import { Link } from "react-router";
import { FEDERATION_EMAIL } from "../config/contact";

export function Footer() {
  const { copy, language } = useLanguage();
  return (
    <footer className="bg-site-navy text-site-on-dark">
      <div className="mx-auto grid max-w-6xl grid-cols-1 justify-items-center gap-5 p-2.5 text-center md:grid-cols-2 md:gap-10 lg:px-6 lg:py-3 min-[1920px]:py-5">
        <section
          aria-labelledby="footer-purpose-title"
          className="flex max-w-md flex-col items-center gap-3 md:gap-2 lg:gap-3 min-[1920px]:gap-4"
        >
          <h2
            id="footer-purpose-title"
            className="flex items-baseline gap-1 text-lg font-extrabold tracking-widest"
          >
            {copy.footer.purposeTitle}{" "}
            <span className="text-lg font-bold text-site-accent-on-dark">
              KENDO
            </span>
          </h2>
          <p className="leading-relaxed">{copy.footer.purpose}</p>
        </section>

        <section
          aria-labelledby="footer-contact-title"
          className="flex max-w-md flex-col items-center gap-3 md:gap-2 lg:gap-3 min-[1920px]:gap-4"
        >
          <h2
            id="footer-contact-title"
            className="text-center text-lg font-bold tracking-wide"
          >
            {copy.footer.contacts}
          </h2>
          <ul className="flex flex-col gap-1 text-base [align-items:self-start] lg:gap-2">
            <li>
              <a
                className={`inline-flex items-center gap-2 underline-offset-4 hover:text-site-accent-soft hover:underline ${focusRingClass}`}
                href={`mailto:${FEDERATION_EMAIL}`}
              >
                <Mail aria-hidden="true" className="size-4 shrink-0" />
                {FEDERATION_EMAIL}
              </a>
            </li>
            <li>
              <a
                className={`inline-flex items-center gap-2 underline-offset-4 hover:text-site-accent-soft hover:underline ${focusRingClass}`}
                href="https://www.instagram.com/federacionkendocostarica"
                target="_blank"
                rel="noopener noreferrer"
              >
                <Instagram aria-hidden="true" className="size-4 shrink-0" />
                @federacionkendocostarica
              </a>
            </li>
          </ul>
        </section>
      </div>
      <div className="px-4 pb-4 md:pb-3">
        <p className="text-center text-xs text-site-on-dark/50">
          <span>{copy.footer.copyright}</span>{" "}
          <span className="block sm:inline">{copy.footer.rights}</span>
          <Link
            className={`ml-2 inline-block text-site-on-dark underline underline-offset-4 ${focusRingClass}`}
            to={PRIVACY_PATHS[language]}
          >
            {language === "es" ? "Política de privacidad" : "Privacy policy"}
          </Link>
        </p>
      </div>
    </footer>
  );
}
