import { NativeDisclosure as FoldPanel } from "@/components/ui";
import film from "../../../demo/hanami/project.demo.json";
import type { Metadata } from "next";
import Link from "next/link";
import { MCP_URL } from "@/components/api";
import { Icon } from "@/components/icons";
import { Copy } from "@/components/ui";
import { Chapter } from "./chapter";
import { CinemaPlayer } from "@/components/cinema-player";
import { GuidedDemo } from "@/components/guided-demo";
import { LightComparison } from "./light-comparison";
import styles from "./guide.module.css";

export const metadata: Metadata = {
  title: "HANAMI · Guía interactiva de RIUI",
  description:
    "Prueba RIUI con MCP o claves propias. Aprende a preparar hojas de personaje y voz, animar con referencias y revisar el raccord.",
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
    title: "Fija el encuadre cuando sea decisivo",
    text: "Si el tamaño de un objeto, la posición del reparto o la composición son críticos, aprueba primero el fotograma. Revisa encuadre, caras, luz y atrezo antes de animarlo.",
  },
  {
    where: "Planos · Acción y posiciones",
    title: "Describe acciones que se puedan filmar",
    text: "Indica qué se ve y se oye, con tiempos y acciones claras. Fija dónde empieza y acaba cada personaje respecto al decorado. Escribe la acción y la cámara en inglés, conserva el diálogo en su idioma y revisa las advertencias del prompt.",
  },
  {
    where: "Planos · Clip y Montaje",
    title: "Corta mientras la acción sigue",
    text: "Si una grabadora cambia de mano, cambia de encuadre mientras se mueve. Conserva su fase, altura y dirección. Revisa el empalme fotograma a fotograma y guarda el fotograma exacto como referencia si el clip siguiente debe partir de él.",
  },
  {
    where: "Recursos · Barrido 360°",
    title: "Fija la geografía desde una plancha",
    text: "Usa la imagen aprobada como inicio de un giro con el punto de cámara fijo. Identifica los ángulos por los hitos del lugar y guarda solo las vistas que puedas verificar. En el plano, menciona el recurso con su @ y define el encuadre en Cámara.",
  },
  {
    where: "Planos · Clip y Montaje",
    title: "Revisa los cortes antes de exportar",
    text: "Compara el final de un clip con el inicio del siguiente. Comprueba el eje, el vestuario, el estado del atrezo y la sincronía de las voces. Si algo falla, corrige el dato que lo gobierna y cotiza ese plano de nuevo.",
  },
];

export default function ProductionGuide() {
  const cast = film.assets
    .filter((a) => a.voice)
    .map((a) => ({
      name: a.name,
      slug: a.slug,
      sample: a.voice!.clipMediaId,
      sheet: a.voice!.sheetVideoMediaId,
      images: ["face", "outfit", "sheet"].map((role) => a.refs.find((r) => r.role === role)!.mediaId),
      lines: film.project.shots.flatMap((s) =>
        s.dialogue.filter((d) => d.assetId === a.id).map((d) => ({ text: d.line, id: d.audioMediaId })),
      ),
    }));
  const clips = film.project.shots.map((s) => ({
    title: s.title,
    slug: s.slug,
    id: s.video.mediaId,
    cuts: s.cuts.length,
  }));
  const movie = film.project.resources.find((r) => r.slug === "hanami-final")!.mediaId;
  return (
    <div className={styles.guide}>
      <a className={styles.skipLink} href="#contenido">
        Saltar al contenido
      </a>
      <header className={styles.header}>
        <div className={styles.wrap}>
          <Link className={styles.brand} href="/" aria-label="RIUI, proyectos">
            <strong>RIUI</strong>
          </Link>
          <nav aria-label="Guía de producción" className={styles.nav}>
            <a href="#hanami">Inicio</a>
            <a href="#conexion">Conexión</a>
            <a href="#motor">Producción</a>
            <Link href="/" className="btn btn--sm">
              Abrir RIUI <Icon name="chevron" size={13} />
            </Link>
          </nav>
        </div>
      </header>

      <main id="contenido" tabIndex={-1}>
        <GuidedDemo cast={cast} clips={clips} movie={movie} />
        <Chapter label="Referencias, voz y continuidad" anchors="motor hoja-personaje hoja-voz anden multiplano">
          <section className={`${styles.wrap} ${styles.section}`} id="motor" aria-labelledby="motor-titulo">
            <div className={styles.engineHeading}>
              <div>
                <h2 id="motor-titulo">Dentro del motor</h2>
                <p>
                  En la prueba técnica, RIUI convirtió referencias, voz y decisiones de dirección en instrucciones
                  que puedes revisar por plano.
                </p>
              </div>
              <a className="btn btn--lg" href="/guia/notas-riui.md" download>
                <Icon name="download" size={15} /> Descargar notas de presentación
              </a>
            </div>
            <div className={styles.engineCards}>
              <article id="hoja-personaje" className={styles.engineCard}>
                <figure>
                  <img
                    src="/guia/hoja-personaje.webp"
                    alt="Hoja de Lucía: vestuario frontal sin cabeza, cuerpo entero de espaldas y primer plano frontal de la cara"
                    width={1280}
                    height={714}
                    loading="lazy"
                  />
                  <figcaption>HANAMI · Hoja de personaje de Lucía</figcaption>
                </figure>
                <div className={styles.engineBody}>
                  <h3>Una cara grande, un vestuario claro</h3>
                  <p>
                    Primero fija la identidad y luego viste al personaje. En la hoja, el frontal sin cabeza ni pelo
                    muestra la ropa y el calzado. La espalda conserva la caída del vestuario y el corte de pelo. El
                    primer plano concentra los píxeles en una sola cara legible.
                  </p>
                  <p>
                    Usa un fondo gris neutro y luz plana. Deja que cada referencia aporte su función, y que la luz
                    venga de la escena.
                  </p>
                </div>
              </article>
              <article id="hoja-voz" className={styles.engineCard}>
                <figure>
                  <CinemaPlayer
                    src="/guia/hoja-voz.mp4"
                    poster="/guia/hoja-voz.webp"
                    title="Hoja de voz animada de Lucía"
                  />
                  <figcaption>HANAMI · Hoja de voz animada de Lucía</figcaption>
                </figure>
                <div className={styles.engineBody}>
                  <h3>Del audio a la hoja de voz</h3>
                  <ol className={styles.connectionSteps}>
                    <li>
                      Sube a <strong>Voz</strong> una muestra de 5–15 s en MP3 o WAV. RIUI la envuelve en un MP4
                      negro de 720p y redondea la duración hacia arriba con silencio.
                    </li>
                    <li>
                      Descarga la hoja, la cara y el vídeo de voz. Usa el prompt compilado para generar el vídeo de
                      dos paneles y adjúntalo con <strong>Subir hoja</strong>.
                    </li>
                    <li>
                      El primer plano continuo aporta cara, voz e interpretación como <code>@videoN</code>. El audio
                      exacto de cada frase va como <code>@audioN</code>.
                    </li>
                  </ol>
                </div>
              </article>
            </div>
            <article id="anden" className={styles.recipe}>
              <div>
                <h3>EL ANDÉN · Cinco planos en un clip</h3>
                <p>
                  La estación, la carta, la despedida, la maleta y la partida. En la versión de 26 s se usaron
                  referencias sin fijar el primer ni el último fotograma.
                </p>
                <p>
                  En el último plano, la locomotora avanza hacia la derecha respecto a las columnas. Los vagones la
                  siguen. Fija el sentido en ese encuadre y compruébalo de nuevo si cambia la cámara.
                </p>
                <p>
                  Si necesitas unir dos clips con la misma composición, puedes reutilizar el fotograma final como
                  inicio del siguiente.
                </p>
                <FoldPanel title="Muestreo de prompts">
                  <p>
                    Pide al asistente que consulte el muestreo de prompts sobre cortes, referencias o continuidad. Puede
                    recuperar los patrones por capítulo y aplicarlos al plano.
                  </p>
                </FoldPanel>
              </div>
              <div>
                {[26, 25].map((seconds) => (
                  <div key={seconds}>
                    <strong>EL ANDÉN · {seconds} s</strong>
                    <CinemaPlayer title={`EL ANDÉN, ${seconds} segundos`} src={`/examples/anden-${seconds}.mp4`} />
                  </div>
                ))}
              </div>
            </article>
            <article id="multiplano" className={styles.recipe}>
              <div>
                <h3>Una acción, varios cortes</h3>
                <p>
                  En HANAMI, los clips cortos de 2–4 planos generados con referencias en Seedance dieron más
                  actuación y ritmo que animar cada plano aislado.
                </p>
                <p>
                  Reúne las hojas del reparto, la plancha del lugar, el atrezo y el diálogo. En{" "}
                  <strong>Planos del clip</strong>, define el tamaño, la lente, la cámara, la duración y la acción
                  de cada corte. Ancla las posiciones al decorado y deja sitio para las reacciones.
                </p>
              </div>
              <div className={styles.beats}>
                <strong>El paseo · 12 s en la prueba técnica</strong>
                <dl>
                  <div>
                    <dt>00–05 s</dt>
                    <dd>Seguimiento del grupo por el canal</dd>
                  </div>
                  <div>
                    <dt>05–09 s</dt>
                    <dd>Seguimiento lateral de la conversación</dd>
                  </div>
                  <div>
                    <dt>09–12 s</dt>
                    <dd>Lucía se adelanta con la cámara</dd>
                  </div>
                </dl>
                <p className={styles.sources}>
                  <a href="https://seed.bytedance.com/en/blog/official-launch-of-seedance-2-0/">
                    Referencias y multiplano en Seedance
                  </a>
                </p>
              </div>
            </article>
          </section>
        </Chapter>

        <Chapter label="Conectar por MCP o con tus claves" anchors="conexion mcp byok">
          <section className={`${styles.wrap} ${styles.section}`} id="conexion" aria-labelledby="conexion-titulo">
            <h2 id="conexion-titulo">Conecta RIUI</h2>
            <div className={styles.connections}>
              <article id="mcp" className={styles.connection} tabIndex={-1}>
                <div className={styles.connectionTitle}>
                  <Icon name="flow" size={23} />
                  <h3>Tu cliente MCP</h3>
                </div>
                <p>
                  Trabaja desde tu asistente habitual. Puede consultar la biblia de RIUI y preparar el guion, las
                  referencias y los planos del proyecto.
                </p>
                <ol className={styles.connectionSteps}>
                  <li>
                    Arranca RIUI con <code>npm run dev</code>.
                  </li>
                  <li>
                    Añade este servidor <strong>Streamable HTTP</strong> en un cliente que pueda acceder a tu
                    instalación local.
                  </li>
                </ol>
                <div className={styles.copy}>
                  <code>{MCP_URL}</code>
                  <Copy text={MCP_URL} />
                </div>
                <p className={styles.connectionNote}>
                  Prueba <code>list_projects</code> y <code>read_bible</code>. Para generar, revisa el prompt y el
                  coste en <code>quote_generation</code> y confirma antes de llamar a <code>generate</code>.
                </p>
              </article>
              <article id="byok" className={styles.connection} tabIndex={-1}>
                <div className={styles.connectionTitle}>
                  <Icon name="settings" size={23} />
                  <h3>Tus claves · BYOK</h3>
                </div>
                <p>
                  Conecta en Ajustes las cuentas que quieras usar. Puedes combinar esta configuración con el acceso
                  por MCP.
                </p>
                <ol className={styles.connectionSteps}>
                  <li>
                    Elige un <strong>modelo de lenguaje con herramientas</strong> para el asistente de RIUI y la
                    ingesta. Pulsa <strong>Guardar y probar</strong>.
                  </li>
                  <li>
                    Configura los proveedores de <strong>imagen, vídeo y voz</strong> que usarás para generar. Las
                    claves quedan en tu instalación.
                  </li>
                </ol>
                <div>
                  <Link href="/ajustes" className="btn btn--primary">
                    Abrir Ajustes <Icon name="chevron" size={14} />
                  </Link>
                </div>
                <p className={styles.connectionNote}>
                  Para practicar sin claves de generación, elige <strong>Simulado (sin coste)</strong> en Planos.
                </p>
              </article>
            </div>
          </section>
        </Chapter>

        <Chapter label="Lista de comprobación por plano" anchors="flujo">
          <section
            className={`${styles.wrap} ${styles.section} ${styles.workflow}`}
            id="flujo"
            aria-labelledby="flujo-titulo"
          >
            <div className={styles.workflowIntro}>
              <h2 id="flujo-titulo">Buenas prácticas para que los planos encajen</h2>
              <LightComparison />
            </div>
            <ol className={styles.practices} role="list">
              {practices.map(({ where, title, text }) => (
                <li key={title} className={styles.practice}>
                  <div>
                    <p className={styles.location}>{where}</p>
                    <h3>{title}</h3>
                    <p>{text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </Chapter>

        <Chapter label="Instalar los proyectos de ejemplo" anchors="probar">
          <section className={`${styles.wrap} ${styles.tryGuide}`} id="probar" aria-labelledby="probar-titulo">
            <div>
              <h2 id="probar-titulo">Prueba el flujo con material real</h2>
              <p>
                En el repositorio, con Node 22, <code>ffmpeg</code> y <code>ffprobe</code>, ejecuta estos comandos.
                Después abre <strong>HANAMI → Planos → El paseo</strong> para ver los cortes y el prompt compilado.
              </p>
              <div className={styles.setup}>
                <pre>
                  <code>{`npm ci\nnpm run seed:demo\nnpm run dev`}</code>
                </pre>
                <Copy text={`npm ci\nnpm run seed:demo\nnpm run dev`} />
              </div>
            </div>
            <Link href="/" className="btn btn--primary btn--lg">
              Ver proyectos <Icon name="chevron" size={14} />
            </Link>
          </section>
        </Chapter>
      </main>
      <footer className={`${styles.wrap} ${styles.footer}`}>
        <Link href="/">RIUI · Guía de producción</Link>
        <a href="https://github.com/delriodevelops/riui/blob/feat/app-mvp/docs/PRODUCTION_BIBLE.md">
          Biblia completa <Icon name="chevron" size={13} />
        </a>
      </footer>
    </div>
  );
}
