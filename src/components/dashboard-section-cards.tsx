import { GlowingCard } from "@/components/ui/glowing-card";

type DashboardSectionCard = {
  key: string;
  label: string;
  value: string;
  hint?: string;
  accentColor?: string;
  comparison?: { value: number; label?: string } | null;
};

export function DashboardSectionCards({ cards }: { cards: DashboardSectionCard[] }) {
  return (
    <section className="animate-in delay-2 grid grid-cols-2 gap-8 px-3 @xl/main:grid-cols-3 @5xl/main:grid-cols-6">
      {cards.map((card) => (
        <GlowingCard
          key={card.key}
          label={card.label}
          value={card.value}
          hint={card.hint}
          accentColor={card.accentColor}
          comparison={card.comparison}
        />
      ))}
    </section>
  );
}
