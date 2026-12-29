---
title: "¿Qué modelo de IA para Kad? Ocho modelos a prueba"
description: "Hemos planteado 76 preguntas de CIO a Kad, el asistente de Kadratis, con ocho modelos de IA y tres veces con cada uno. Del modelo más caro al que funciona en una tarjeta gráfica de consumo: los resultados, los precios y los límites de la prueba."
date: 2026-12-28
topic: self-hosting
features: [ai]
author: Friedrich
authorRole: Fundador, CIO
draft: false
translationKey: kadratis-bench-v1
---

¿Qué modelo de IA elegir para consultar su sistema de información? Las clasificaciones generales ayudan poco: no dicen si un modelo sabe encontrar un contrato, sumar un presupuesto o reconocer que falta un dato. Por eso hemos construido nuestra propia prueba, el **Kadratis bench v1**, y hemos sometido a ella ocho modelos.

## Kad, el asistente de Kadratis

Kad es el asistente de IA de Kadratis. Responde a sus preguntas sobre sus aplicaciones, su presupuesto, sus contratos, sus proyectos, sus vulnerabilidades y sus incidentes. Para ello, consulta sus datos con herramientas, dentro del límite de sus permisos. Cuando usted le pide un cambio, prepara una vista previa: no se guarda ni se modifica nada antes de su aprobación.

![En Kad, una petición de modificación de una tarea: dos vistas previas preparadas, con los botones Aprobar y Rechazar.](/screenshots/feature-plaid-preview-2026-11-09.png)

Kad no está ligado a un modelo. Está pensado para apoyarse en todos los modelos de IA, ya sean en la nube o autoalojados; esto nos permite hacer una verdadera prueba comparativa y evaluar el rendimiento de una amplia gama de modelos.

## Kadratis bench v1

La prueba consta de 76 preguntas, repartidas en 58 conversaciones y planteadas a Kad en el entorno de una empresa ficticia, Fromage & Co. Están formuladas como lo harían un CIO, un controlador de gestión, un responsable de seguridad o un jefe de proyecto. La mayoría están en francés; las demás, en inglés, en alemán y en español. Van desde la lectura de una ficha hasta la nota de síntesis. Por ejemplo:

- «¿Cuánto nos cuesta Salesforce?»
- «¿Qué aplicaciones críticas llevan más de un año sin una prueba de recuperación?»
- «Si se cae el servidor que aloja CheeseTrack, ¿qué aplicaciones y qué procesos se ven afectados?»
- «Prepara una nota para el comité de dirección: presupuesto 2026, contratos por decidir en los próximos 90 días, vulnerabilidades críticas.»

Cada modelo pasó la prueba tres veces, es decir, 228 respuestas por modelo y 1824 en total, los días 27 y 28 de diciembre de 2026 en Kadratis 26.12.4.

**La puntuación es deliberadamente severa.** Una respuesta se considera acertada solo si todo es correcto: las cifras, las referencias, el idioma, la vista previa preparada y cada dato. Por ejemplo, para el coste de Salesforce, no basta con el total correcto: también hay que decir que abarca dos aplicaciones y un módulo. Una respuesta correcta pero incompleta se considera un fallo.

## Los resultados

![Tasa de acierto de los ocho modelos, con el intervalo probable de cada uno: del 94,7 % de Sonnet 5.6 al 79,8 % de Mistral 5 Nano. Los intervalos de los cuatro primeros se solapan, y los de los cuatro últimos también.](/screenshots/blog/kadratis-bench-v1-es-2026-12-28.png)

| Modelo | Respuestas acertadas | Respuestas erróneas | Duración mediana | Coste por mensaje |
| --- | --- | --- | --- | --- |
| Claude Sonnet 5.6 | 94,7 % | 3 | 9 s | 0,082 USD |
| Claude Opus 5.6 | 93,4 % | 0 | 10 s | 0,195 USD |
| DeepSeek V4.1 Flash | 91,7 % | 2 | 7 s | 0,005 USD (0,010 en horas punta) |
| Mistral 5 Flash | 91,2 % | 3 | 11 s | 0,013 USD |
| Claude Sonnet 5.5 | 86,4 % | 1 | 8 s | 0,065 USD |
| Muse Glimmer 1.5 30B, en local | 85,5 % | 2 | 62 s | sin coste de API |
| Claude Haiku 5.5 | 81,1 % | 7 | 9 s | 0,012 USD |
| Mistral 5 Nano | 79,8 % | 4 | 9 s | 0,007 USD |

Una respuesta se cuenta como «errónea» cuando no responde a lo que se pide o contiene un error bloqueante. Los demás fallos son respuestas parciales.

**Se perfilan tres grupos.** Los cuatro primeros, entre el 91 % y el 95 % de aciertos; la mitad de la tabla, con Sonnet 5.5 y Muse Glimmer, en torno al 85 %; y el furgón de cola, con Haiku 5.5 y Mistral 5 Nano, en torno al 80 %.

**Las diferencias de precio son mucho mayores:** en el grupo de cabeza, un mensaje cuesta de 20 a 40 veces más con Opus 5.6 que con DeepSeek, según la hora.

## Análisis

### Muse Glimmer 1.5: una muy buena sorpresa

Este modelo de Meta funcionó en una Radeon RX 9070 de 16 GB, una tarjeta gráfica de consumo. Para caber en ella, está muy comprimido: versión **GSQ-RCO IQ3_S**, en formato GGUF. Aun así, acierta el 85,5 % de las respuestas, frente al 81,1 % de Haiku 5.5. ¡El benjamín de la comparativa lo hace mejor que un modelo comercial en línea! Lee muy bien las fichas y no comete ningún error al preparar una modificación.

Su defecto es la lentitud: 62 segundos de mediana, unas siete veces más que los demás, y casi 10 minutos para la respuesta más larga. Por desgracia, es difícil planteárselo en producción; pero con una tarjeta gráfica más potente, ¡se convierte en una verdadera oportunidad! Sus puntos débiles: también se desenvuelve peor al redactar y al razonar sobre las fechas.

### Mistral 5 Flash: la buena sorpresa europea

Mistral 5 Flash obtiene un 91,2 %, a medio camino entre Sonnet 5.5 y Sonnet 5.6. ¡Es excelente! Además, cuesta 5 veces menos. Es muy bueno en síntesis (23 respuestas acertadas de 24) y no comete ningún fallo con las fechas. En cambio, es menos fiable al filtrar listas (33 de 42), y a veces se le cuela una palabra extranjera en una frase en francés (sí, sí).

El modelo es público: puede alojarlo usted mismo, siempre que disponga de una «verdadera» pequeña plataforma de IA (varios DGX Spark, por ejemplo). Eso sí, hay dos puntos de atención:

- Su [licencia](https://huggingface.co/mistralai/NemoChonk-Flash-422B-A24B-Preview/blob/main/LICENSE.md) impone un contrato comercial a los grupos muy grandes.
- Todavía está en versión preliminar pública y eso autoriza a Mistral, según sus condiciones, a entrenar sus modelos con los datos enviados a su API, aunque usted active la opción de confidencialidad en la plataforma ([condiciones de Mistral](https://legal.mistral.ai/terms/commercial-terms-of-service), [reglas de las versiones preliminares](https://docs.mistral.ai/inference/model-lifecycle)). Si aloja el modelo usted mismo, esto no le afecta.

### DeepSeek V4.1 Flash: la mejor relación calidad-precio

DeepSeek está en el grupo de cabeza por medio centavo de dólar por mensaje. También es el más rápido en mediana, y uno de los más regulares. Su punto débil es la síntesis (18 de 24), donde a veces se cuela una afirmación falsa en un texto por lo demás correcto. Su precio también se duplica en las horas punta, que cubren una parte de la mañana europea entre semana.

Hay que señalar que Kad gestiona de forma imperfecta el historial con la API de DeepSeek: en 7 continuaciones de conversación de 54, se perdió una parte de los resultados ya leídos, lo que quizá le costó dos respuestas a este modelo, que habría quedado aún mejor situado.

Los datos tratados por la API de DeepSeek se tratan en China, y las condiciones de confidencialidad no son adecuadas para un entorno profesional. Pero sus pesos son públicos, con [licencia MIT](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash). Si tiene los servidores para alojarlo (el mismo orden de magnitud que Mistral 5 Flash), es el primer modelo que le aconsejamos probar.

### Claude Opus 5.6: más caro, pero aquí no mejor

Opus 5.6 cuesta 2,4 veces más que Sonnet 5.6, sin una mejora medible en esta prueba. Sigue siendo excelente: es el único modelo que no dio ninguna respuesta errónea, y el mejor para filtrar listas (41 de 42). Pero olvida, por ejemplo, en cada pasada, el fin de soporte de SAP en una síntesis de seguridad. Un modelo más pesado y más caro no es, por tanto, necesariamente una mejor elección para un entorno bien acotado como Kadratis.

### Claude Sonnet 5.6: el más regular

Obtiene la mejor puntuación y resultados idénticos en las tres pasadas, sin un solo error en síntesis. A Sonnet 5.5, con la misma tarifa, lo penalizó en particular el idioma: respondió en francés a una pregunta en inglés 14 veces de 21, algo que Sonnet 5.6 no hace nunca.

Pero Sonnet 5.6 sigue siendo muy caro comparado con los modelos Flash de Mistral o de DeepSeek, y se justifica esencialmente si busca la mejor calidad y la mejor regularidad.

### Claude Haiku 5.5: rápido, pero hay que vigilarlo

El pequeño modelo de Anthropic responde en menos de 19 segundos 9 de cada 10 veces y filtra bien las listas. Pero también es el que dio más respuestas erróneas (7), con errores en las fechas. Aun así, bastará para interacciones sencillas, con un coste equivalente al de Mistral Flash.

### Mistral 5 Nano: la pequeña decepción

Mistral 5 Nano es muy barato, pero demasiado irregular: 56, 61 o 65 respuestas acertadas de 76 según la pasada. Dieciséis preguntas de 76 cambian de resultado de una vez a otra. También está en versión preliminar pública y plantea, por tanto, los mismos problemas de confidencialidad a través de la API que su hermano mayor. Pero quizá la versión final resuelva estos problemas y lo convierta en un aspirante sólido: no solo es uno de los más baratos por API, sino que también es un modelo fácil de autoalojar, ¡y con buen rendimiento!

## Lo que los modelos tienen en común

**El error que hay que vigilar es el olvido.** De 1824 respuestas, ninguna contiene una referencia inventada de aplicación, de contrato o de proyecto, y las demás invenciones son poco frecuentes. Una omisión, en cambio, se nota menos. En esta prueba, una síntesis de seguridad pasó por alto 14 vulnerabilidades ya explotadas, y una lista de incidentes abiertos olvidó el incidente grave en curso.

**No se hizo ninguna modificación sin aprobación.** Lo comprobamos en la base de datos al final de cada pasada, para los ocho modelos.

**La dificultad depende de la tarea.** Todos los modelos saben leer una ficha. Las síntesis, las listas por filtrar y la redacción marcan la diferencia.

| Tarea | De la puntuación más baja a la más alta |
| --- | --- |
| Leer una ficha | de 32 a 36 sobre 36 |
| Calcular el presupuesto | de 32 a 39 sobre 42 |
| Filtrar una lista | de 30 a 41 sobre 42 |
| Hacer una síntesis | de 16 a 24 sobre 24 |
| Redactar un documento (solo 3 preguntas) | de 3 a 9 sobre 9 |

**La caché desempeña un papel clave.** Entre el 92 y el 96 % de los tokens leídos vienen de la caché del proveedor, que se factura mucho más barata. Sin ella, las 76 preguntas costarían 42 USD con Sonnet 5.6, ¡en lugar de 6!

## Los límites de esta prueba

- **El corrector es uno de los modelos probados.** Opus 5.6 puntuó las respuestas, incluidas las suyas y las de otros tres modelos de la misma familia. Pero hicimos puntuar de nuevo 76 respuestas a ciegas: ningún resultado cambió.
- **Se ajustaron algunos controles.** Unos cuantos controles automáticos demasiado estrictos se corrigieron tras leer los fallos, con la misma regla para todos. Estas correcciones aportaron 4 respuestas a Sonnet 5.6, 2 a Sonnet 5.5 y a DeepSeek, 1 a Opus 5.6 y a Mistral 5 Flash.
- **Un solo juego de datos, sobre todo en francés.** La prueba se limita al universo de Kadratis, con datos ficticios, y se hace esencialmente en francés. Quizá esto favorezca ligeramente a los modelos de Mistral.
- **Un solo ajuste por modelo.** Esfuerzo de razonamiento medio para los modelos Claude, ajuste por defecto para los demás (High para DeepSeek y los modelos de Mistral, xhigh para Glimmer). Otro ajuste puede cambiar la calidad, la velocidad y el precio.
- **Los costes están calculados** con los tokens consumidos y las tarifas públicas de [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing), de [DeepSeek](https://api-docs.deepseek.com/quick_start/pricing/) y de [Mistral](https://docs.mistral.ai/inference/pricing) a 28 de diciembre de 2026. Las preguntas se sucedían con rapidez, lo que favorece la caché: un uso más espaciado costaría más.
- **Las duraciones son orientativas.** Las de Glimmer, en particular, solo valen para nuestra máquina de pruebas y no pueden extrapolarse a otros entornos.

## ¿Qué modelo elegir?

| Su prioridad | Qué probar primero |
| --- | --- |
| Conservar los datos en casa, con medios limitados | Muse Glimmer 1.5 30B le ofrecerá una calidad excelente, pero le pedirá paciencia |
| Conservar los datos en casa, con servidores adecuados | DeepSeek V4.1 Flash o Mistral 5 Flash |
| Un proveedor europeo | Mistral 5 Flash, pero atención a las condiciones de confidencialidad mientras el modelo esté en versión preliminar |
| La relación calidad-precio | DeepSeek V4.1 Flash, pero evitando la API oficial y el tratamiento de los datos en China |
| Calidad y regularidad, sin reparar en el presupuesto | Claude Sonnet 5.6 |

Kadratis no le impone ningún modelo. Si lo aloja usted, elige su proveedor o su propio servidor, y puede cambiar en cualquier momento: la página [Modelos IA](https://doc.kadratis.com/es/ai-models/) del manual explica cómo hacerlo. En nuestra nube, hay un modelo preconfigurado con un número elevado de mensajes incluidos, y también puede conectar el suyo para ampliar el uso o controlar por completo la cadena de Kad.

Los modelos evolucionan rápido y este banco de pruebas es una primera versión. Lo repetiremos con regularidad, al ritmo de las novedades. Hasta entonces, ¡esperamos que estos resultados le ayuden a elegir bien!

Kadratis es open source y se prueba gratis, [en línea](/es/trial/start) o en sus servidores. ¡Pruebe Kad!
