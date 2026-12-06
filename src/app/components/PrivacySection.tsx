import { FEDERATION_EMAIL } from "../config/contact";
import { useLanguage, type Language } from "../config/i18n";
import { focusRingClass } from "../styles/shared";

interface PolicySection {
  title: string;
  paragraphs: string[];
  link?: { label: string; href: string };
}

const emailLink = {
  label: FEDERATION_EMAIL,
  href: `mailto:${FEDERATION_EMAIL}`,
};
const googlePolicyUrl =
  "https://developers.google.com/terms/api-services-user-data-policy";
const policyVersion = "2026-12-06";

const policy: Record<
  Language,
  { title: string; versionLabel: string; sections: PolicySection[] }
> = {
  es: {
    title: "Política de privacidad",
    versionLabel: "Versión del 6 de diciembre de 2026",
    sections: [
      {
        title: "Quiénes somos",
        paragraphs: [
          "La Federación de Asociaciones de Kendo (FAK) es responsable de fak-kendo.org. Su domicilio declarado es Moravia, San José, Costa Rica.",
          "Puede contactar a la Secretaría de la Federación por correo electrónico.",
        ],
        link: emailLink,
      },
      {
        title: "Qué cubre esta política",
        paragraphs: [
          "Esta política explica cómo usamos la información de Google Calendar y Google Drive para publicar el calendario, los afiches y las galerías de eventos. Para visitar el sitio no es necesario crear una cuenta ni iniciar sesión. La sincronización no recoge datos de los visitantes mediante las APIs de Google.",
        ],
      },
      {
        title: "Qué datos de Google usamos",
        paragraphs: [
          "Google Calendar. La sincronización lee títulos, fechas, lugares y descripciones de los eventos mediante el enlace iCalendar configurado para el sitio.",
          "Google Drive. Una cuenta administradora autoriza el acceso. La sincronización busca, crea o vincula carpetas de eventos, consulta sus imágenes y su actividad, y descarga las imágenes seleccionadas para generar afiches y galerías.",
        ],
      },
      {
        title: "Para qué los usamos",
        paragraphs: [
          "Usamos estos datos para mantener el calendario, los afiches y las galerías de la Federación. No vendemos estos datos, no los usamos para publicidad ni los entregamos a terceros para sus propios fines.",
          "El uso y la transferencia de la información obtenida de las APIs de Google están sujetos a la política de Google, incluidos sus requisitos de uso limitado.",
        ],
        link: {
          label:
            "Política de datos de usuario de los servicios de API de Google",
          href: googlePolicyUrl,
        },
      },
      {
        title: "Qué se publica",
        paragraphs: [
          "Los datos de eventos, afiches y fotos que incorpora la sincronización se pueden ver en el sitio y en los archivos del repositorio público. Las carpetas vinculadas a eventos pueden alimentar automáticamente esas galerías. Quien aporta imágenes debe colocar en esas carpetas únicamente material destinado a publicación y contar con las autorizaciones correspondientes. Si una persona menor de edad es identificable en una foto, debe obtener la autorización de su representante antes de publicar la imagen.",
        ],
      },
      {
        title: "Dónde se almacenan y quién los procesa",
        paragraphs: [
          "GitHub Actions procesa los datos para generar el sitio, GitHub conserva los archivos que se publican y Cloudflare Pages entrega las páginas y las imágenes a los visitantes. Las solicitudes a Google se realizan mediante HTTPS. Las credenciales de Drive se guardan en un secreto de GitHub Actions.",
        ],
      },
      {
        title: "Cuánto tiempo se conservan",
        paragraphs: [
          "Los archivos operativos de la sincronización en GitHub Actions tienen una retención configurada de 30 días. Las páginas y galerías se conservan como archivo histórico mientras sean pertinentes para ese fin. Versiones anteriores pueden permanecer en el historial del repositorio o en copias de terceros.",
        ],
      },
      {
        title: "Sus derechos",
        paragraphs: [
          "De acuerdo con la Ley 8968, usted puede solicitar acceso, rectificación o supresión de sus datos personales, incluida una foto en la que aparezca. Si la solicitud se refiere a una publicación, indique el evento y el enlace, si los conoce. La Federación resuelve estas solicitudes gratuitamente en un plazo de cinco días hábiles, conforme a la ley y su reglamento.",
          "Si considera que sus derechos no fueron atendidos, puede presentar una denuncia ante la Agencia de Protección de Datos de los Habitantes (PRODHAB).",
        ],
        link: emailLink,
      },
      {
        title: "Revocar el acceso a Google Drive",
        paragraphs: [
          "La cuenta que autorizó el acceso a Drive puede revocarlo desde la configuración de su cuenta de Google. Esto detiene el acceso futuro con esa autorización. La credencial guardada en GitHub se administra por separado. Para solicitar el retiro de contenido que ya se publicó, contacte a Secretaría.",
        ],
      },
      {
        title: "Cambios",
        paragraphs: [
          "Publicaremos en esta página cualquier actualización de la política junto con la fecha de la nueva versión.",
        ],
      },
    ],
  },
  en: {
    title: "Privacy Policy",
    versionLabel: "Version dated December 6, 2026",
    sections: [
      {
        title: "Who we are",
        paragraphs: [
          "The Federation of Kendo Associations (FAK) is responsible for fak-kendo.org. Its declared domicile is Moravia, San José, Costa Rica.",
          "You can contact the Federation’s Secretariat by email.",
        ],
        link: emailLink,
      },
      {
        title: "What this policy covers",
        paragraphs: [
          "This policy explains how we use information from Google Calendar and Google Drive to publish our event calendar, posters and photo galleries. Visitors can browse the site without creating an account or signing in. The integration does not collect visitor data through Google APIs.",
        ],
      },
      {
        title: "What Google data we use",
        paragraphs: [
          "Google Calendar. The integration reads event titles, dates, locations and descriptions from the iCalendar feed configured for the site.",
          "Google Drive. An administrator account authorizes access. The integration finds, creates or links event folders, reads their image metadata and activity, and downloads selected images to create event posters and galleries.",
        ],
      },
      {
        title: "How we use the data",
        paragraphs: [
          "We use this data to maintain the Federation’s event calendar, posters and galleries. We do not sell it, use it for advertising or provide it to third parties for their own purposes.",
          "Our use and transfer of information obtained through Google APIs are subject to Google’s policy, including its Limited Use requirements.",
        ],
        link: {
          label: "Google API Services User Data Policy",
          href: googlePolicyUrl,
        },
      },
      {
        title: "What we publish",
        paragraphs: [
          "Event details, posters and photos imported by the integration can be viewed on the site and in the public repository. Folders linked to events can feed those galleries automatically. Image contributors must put only material intended for publication in those folders and obtain the required permissions. If a minor can be identified in a photo, contributors must obtain authorization from the minor’s representative before the photo is published.",
        ],
      },
      {
        title: "Storage and service providers",
        paragraphs: [
          "GitHub Actions processes the data to build the site, GitHub retains the published files and Cloudflare Pages serves the pages and images to visitors. Requests to Google use HTTPS. The Drive credentials are stored as a GitHub Actions secret.",
        ],
      },
      {
        title: "How long we keep the data",
        paragraphs: [
          "The integration’s operational artifacts in GitHub Actions are configured to expire after 30 days. We keep event pages and galleries as a historical archive for as long as they remain relevant to that purpose. Earlier versions may remain in the repository history or in third-party copies.",
        ],
      },
      {
        title: "Your rights",
        paragraphs: [
          "Under Costa Rican Law 8968, you may request access to, correction of or deletion of your personal data, including photos in which you appear. If your request concerns a publication, include the event and link if you know them. The Federation resolves these requests free of charge within five business days, in accordance with the law and its regulations.",
          "If you believe your rights were not addressed, you may file a complaint with Costa Rica’s Data Protection Agency (PRODHAB).",
        ],
        link: emailLink,
      },
      {
        title: "Revoking access to Google Drive",
        paragraphs: [
          "The account that authorized Drive access can revoke it in its Google Account settings. This stops future access under that authorization. The credential stored in GitHub is managed separately. To request removal of published material, contact the Secretariat.",
        ],
      },
      {
        title: "Changes",
        paragraphs: [
          "We will publish any changes to this policy on this page with the date of the new version.",
        ],
      },
    ],
  },
};

export function PrivacySection() {
  const { language } = useLanguage();
  const { title, versionLabel, sections } = policy[language];

  return (
    <article className="mx-auto grid max-w-3xl gap-6 px-3 py-8 leading-relaxed sm:px-6">
      <header className="grid gap-2">
        <h1 className="text-3xl font-bold sm:text-4xl">{title}</h1>
        <p>
          <time dateTime={policyVersion}>{versionLabel}</time>
        </p>
      </header>
      {sections.map((section, index) => (
        <section key={section.title} className="grid gap-2">
          <h2 className="text-xl font-bold">
            {index + 1}. {section.title}
          </h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          {section.link && (
            <p>
              <a
                className={`underline underline-offset-4 ${focusRingClass}`}
                href={section.link.href}
              >
                {section.link.label}
              </a>
            </p>
          )}
        </section>
      ))}
    </article>
  );
}
