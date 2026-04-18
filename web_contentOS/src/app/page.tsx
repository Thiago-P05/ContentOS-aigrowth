import Nav from "@/components/nav";
import Hero from "@/components/hero";
import Pain from "@/components/pain";
import ProductOverview from "@/components/product-overview";
import Features from "@/components/features";
import Agents from "@/components/agents";
import HowItWorks from "@/components/how-it-works";
import ForWho from "@/components/for-who";
import EarlyAccess from "@/components/early-access";
import CtaSection from "@/components/cta-section";
import Faq from "@/components/faq";
import Footer from "@/components/footer";

export default function Home() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <Pain />
        <ProductOverview />
        <Features />
        <Agents />
        <HowItWorks />
        <ForWho />
        <EarlyAccess />
        <CtaSection />
        <Faq />
      </main>
      <Footer />
    </>
  );
}
