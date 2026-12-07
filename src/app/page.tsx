import { getAllShoes } from "@/services/shoe.service";
import { resolveInitialShoes } from "@/lib/load-initial-shoes";
import { ShoeCatalogClient } from "@/components/ShoeCatalogClient";

export const revalidate = 3600;

export default async function HomePage() {
  const shoes = await resolveInitialShoes(() => getAllShoes());
  return <ShoeCatalogClient initialShoes={shoes} />;
}
