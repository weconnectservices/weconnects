import { PublicLanding } from "@/app/components/public-landing";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL, SOCIAL_IMAGE_PATH } from "@/lib/site";

export default function Home() {
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${SITE_URL}/#organization`,
        name: SITE_NAME,
        url: SITE_URL,
        logo: `${SITE_URL}/logomax.png`,
        image: `${SITE_URL}${SOCIAL_IMAGE_PATH}`,
        description: SITE_DESCRIPTION,
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        url: SITE_URL,
        name: SITE_NAME,
        description: SITE_DESCRIPTION,
        publisher: { "@id": `${SITE_URL}/#organization` },
        inLanguage: "en",
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${SITE_URL}/#software`,
        name: SITE_NAME,
        url: SITE_URL,
        description: SITE_DESCRIPTION,
        applicationCategory: "BusinessApplication",
        applicationSubCategory: "AI voice agent and outbound calling software",
        operatingSystem: "Web",
        image: `${SITE_URL}${SOCIAL_IMAGE_PATH}`,
        provider: { "@id": `${SITE_URL}/#organization` },
        featureList: [
          "AI voice agents",
          "Outbound call automation",
          "Multilingual voice conversations",
          "Call transcripts and summaries",
          "BPO operations workspace",
          "Role-based access controls",
        ],
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }}
      />
      <PublicLanding />
    </>
  );
}
