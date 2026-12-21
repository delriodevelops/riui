"use client";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import styles from "./guide.module.css";

export function LightComparison() {
  const [lit, setLit] = useState(true);

  return (
    <figure className={styles.comparison}>
      <div className={styles.comparisonImage}>
        <img src="/guia/hanami-encendidos.webp" alt="Paseo de HANAMI con los farolillos encendidos" width={960} height={540} hidden={!lit} loading="lazy" />
        <img src="/guia/hanami-apagados.webp" alt="El mismo paseo con los farolillos apagados" width={960} height={540} hidden={lit} loading="lazy" />
      </div>
      <figcaption className={styles.comparisonCaption}>
        <strong>HANAMI · Dos estados de luz</strong>
        <div className={styles.switch} role="group" aria-label="Estado de los farolillos">
          <Button variant="custom" type="button" aria-pressed={lit} onClick={() => setLit(true)}>Encendidos</Button>
          <Button variant="custom" type="button" aria-pressed={!lit} onClick={() => setLit(false)}>Apagados</Button>
        </div>
        <p>Cuando se apagan los farolillos, cambia el estado de luz. El paseo conserva su trazado, el canal y el torii.</p>
      </figcaption>
    </figure>
  );
}
