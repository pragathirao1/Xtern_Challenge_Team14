import { redirect } from "next/navigation";

// For simplicity, immediately route users to the Orders page.
export default function HomePage() {
  redirect("/orders");
}

