import type { Metadata } from "next";
import Link from "next/link";
import { MCP_URL } from "@/components/api";
import { Icon } from "@/components/icons";
import { Copy } from "@/components/ui";
import { LightComparison } from "./light-comparison";
import styles from "./guide.module.css";

export const metadata: Metadata = {
  title: "RIUI — Guía de producción con MCP y BYOK",
  description: "Conecta RIUI a tu cliente MCP o usa tus propias claves. Aprende a fijar referencias, luz y raccord antes de animar.",
};

const practices = [
  {
    where: "Guion · Biblia",
    title: "Fija el lugar, la luz y la escala",
    text: "Ancla las posiciones a puntos fijos del decorado. En EL ANDÉN, la puerta del vagón queda a 12 m del reloj. La maleta mide 60 cm y se queda bajo el reloj al cambiar de cámara.",
  },
  {
    where: "Recursos",
    title: "Da una función a cada referencia",
    text: "Usa la cara para la identidad, el vestuario para la ropa y la hoja de personaje para unirlos. Guarda una plancha vacía y un contraplano para el lugar. Llama a esos materiales con @ para reutilizarlos.",
  },
  {
    where: "Planos · Fotograma inicial",
    title: "Aprueba una imagen antes de animar",
    text: "Compón el decorado vacío desde la cámara del plano. Después coloca al reparto y revisa encuadre, caras, luz y atrezo. Ese fotograma aprobado le da al modelo de vídeo un punto de partida concreto.",
  },
  {
    where: "Planos · Acción y posiciones",
    title: "Describe acciones que se puedan filmar",
    text: "Indica qué se ve y se oye, con tiempos y acciones claras. Fija dónde empieza y acaba cada personaje respecto al decorado. Escribe la acción y la cámara en inglés, conserva el diálogo en su idioma y revisa las advertencias del prompt.",
  },
  {
    where: "Planos · Clip y Montaje",
    title: "Revisa los cortes antes de exportar",
    text: "Compara el final de un clip con el inicio del siguiente. Comprueba el eje, el vestuario, el estado del atrezo y la sincronía de las voces. Si algo falla, corrige el dato que lo gobierna y cotiza ese plano de nuevo.",
  },
];

export default function ProductionGuide() {
  return (
    <div className={styles.guide}>
      <a className={styles.skipLink} href="#contenido">Saltar al contenido</a>
      <header className={styles.header}>
        <div className={styles.wrap}>
          <Link className={styles.brand} href="/" aria-label="RIUI, proyectos">
            <span className="rail__logo" aria-hidden="true">R</span>
            <strong>RIUI</strong>
          </Link>
          <nav aria-label="Guía de producción" className={styles.nav}>
            <a href="#conexion">Conexión</a>
            <a href="#flujo">Buenas prácticas</a>
            <Link href="/" className="btn btn--sm">Abrir RIUI <Icon name="chevron" size={13} /></Link>
          </nav>
        </div>
      </header>

      <main id="contenido" tabIndex={-1}>
        <section className={`${styles.wrap} ${styles.hero}`}>
          <div className={styles.heroCopy}>
            <p className={styles.kicker}>Guía de producción</p>
            <h1>Del guion a planos que encajan.</h1>
            <p className={styles.heroLead}>Fija el reparto, la luz y el espacio antes de animar. Conecta tu cliente por MCP o usa tus propias claves (BYOK).</p>
            <div className={styles.actions}>
              <a className="btn btn--primary btn--lg" href="#mcp">Conectar por MCP <Icon name="chevron" size={14} /></a>
              <a className="btn btn--lg" href="#byok">Usar mis claves</a>
            </div>
          </div>
          <figure className={styles.heroImage}>
            <img src="/guia/el-anden.webp" alt="Una mujer y una maleta bajo el reloj del andén mientras se aleja el tren" width={1280} height={720} fetchPriority="high" />
            <figcaption><strong>EL ANDÉN</strong><span>Fotograma del montaje de producción</span></figcaption>
          </figure>
        </section>

        <section className={`${styles.wrap} ${styles.section}`} id="conexion" aria-labelledby="conexion-titulo">
          <h2 id="conexion-titulo">Conecta RIUI</h2>
          <div className={styles.connections}>
            <article id="mcp" className={styles.connection} tabIndex={-1}>
              <div className={styles.connectionTitle}><Icon name="flow" size={23} /><h3>Tu cliente MCP</h3></div>
              <p>Trabaja desde tu asistente habitual. Puede consultar la biblia de RIUI y preparar el guion, las referencias y los planos del proyecto.</p>
              <ol className={styles.connectionSteps}>
                <li>Arranca RIUI con <code>npm run dev</code>.</li>
                <li>Añade este servidor <strong>Streamable HTTP</strong> en un cliente que pueda acceder a tu instalación local.</li>
              </ol>
              <div className={styles.copy}><code>{MCP_URL}</code><Copy text={MCP_URL} /></div>
              <p className={styles.connectionNote}>Prueba <code>list_projects</code> y <code>read_bible</code>. Para generar, revisa el prompt y el coste en <code>quote_generation</code> y confirma antes de llamar a <code>generate</code>.</p>
            </article>
            <article id="byok" className={styles.connection} tabIndex={-1}>
              <div className={styles.connectionTitle}><Icon name="settings" size={23} /><h3>Tus claves · BYOK</h3></div>
              <p>Conecta en Ajustes las cuentas que quieras usar. Puedes combinar esta configuración con el acceso por MCP.</p>
              <ol className={styles.connectionSteps}>
                <li>Elige un <strong>modelo de lenguaje con herramientas</strong> para el asistente de RIUI y la ingesta. Pulsa <strong>Guardar y probar</strong>.</li>
                <li>Configura los proveedores de <strong>imagen, vídeo y voz</strong> que usarás para generar. Las claves quedan en tu instalación.</li>
              </ol>
              <div><Link href="/ajustes" className="btn btn--primary">Abrir Ajustes <Icon name="chevron" size={14} /></Link></div>
              <p className={styles.connectionNote}>Para practicar sin claves de generación, elige <strong>Simulado (sin coste)</strong> en Planos.</p>
            </article>
          </div>
        </section>

        <section className={`${styles.wrap} ${styles.section} ${styles.workflow}`} id="flujo" aria-labelledby="flujo-titulo">
          <div className={styles.workflowIntro}>
            <h2 id="flujo-titulo">Buenas prácticas para que los planos encajen</h2>
            <LightComparison />
          </div>
          <ol className={styles.practices} role="list">
            {practices.map(({ where, title, text }) => (
              <li key={where} className={styles.practice}>
                <div>
                  <p className={styles.location}>{where}</p>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className={`${styles.wrap} ${styles.tryGuide}`} aria-labelledby="probar-titulo">
          <div>
            <h2 id="probar-titulo">Prueba el flujo con material real</h2>
            <p><code>npm run seed:demo</code> carga EL ANDÉN y HANAMI con sus referencias y material de producción.</p>
          </div>
          <Link href="/" className="btn btn--primary btn--lg">Ver proyectos <Icon name="chevron" size={14} /></Link>
        </section>
      </main>
      <footer className={`${styles.wrap} ${styles.footer}`}>
        <Link href="/">RIUI · Guía de producción</Link>
        <a href="https://github.com/delriodevelops/riui/blob/feat/app-mvp/docs/PRODUCTION_BIBLE.md">Biblia completa <Icon name="chevron" size={13} /></a>
      </footer>
    </div>
  );
}
