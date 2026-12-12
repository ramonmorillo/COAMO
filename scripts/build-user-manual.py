#!/usr/bin/env python3
"""Genera el manual de usuario de COAMO (PDF) -> public/documents/coamo-manual-usuario.pdf

Uso:  python3 scripts/build-user-manual.py
Requiere: reportlab y Pillow. Las capturas (datos sintéticos de prueba, sin pacientes reales) están en docs/manual/img/.
El contenido describe lo que la herramienta hace hoy; si cambia una pantalla, actualizar este fichero y regenerar.
No reproduce el texto de ningún cuestionario protegido (EQ-5D-3L): solo explica cómo se usa.
"""
import os
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (BaseDocTemplate, Frame, Image, KeepTogether, PageBreak, PageTemplate, Paragraph, Spacer, Table, TableStyle)
from reportlab.platypus.tableofcontents import TableOfContents

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'documents', 'coamo-manual-usuario.pdf')
IMG = os.path.join(ROOT, 'docs', 'manual', 'img')
FONTS = '/usr/share/fonts/truetype/dejavu/'
pdfmetrics.registerFont(TTFont('DV', FONTS + 'DejaVuSans.ttf'))
pdfmetrics.registerFont(TTFont('DV-B', FONTS + 'DejaVuSans-Bold.ttf'))
pdfmetrics.registerFont(TTFont('DV-M', FONTS + 'DejaVuSansMono.ttf'))
pdfmetrics.registerFontFamily('DV', normal='DV', bold='DV-B', italic='DV', boldItalic='DV-B')

VERSION = 'Versión 1.0 · 12/12/2026'
IDENT = 'Servicio de Farmacia · Hospital Universitario de Valme · Consultas Externas · Creado por Ramón Morillo · diciembre 2026'
BURGUNDY = colors.HexColor('#7a1f3d')
GREY = colors.HexColor('#5b6770')
LIGHT = colors.HexColor('#f4eef0')
INFO = colors.HexColor('#eaf1f6')
WARN = colors.HexColor('#fff4dd')

body = ParagraphStyle('body', fontName='DV', fontSize=9.2, leading=13.2, spaceAfter=5, alignment=TA_LEFT)
small = ParagraphStyle('small', parent=body, fontSize=8, leading=11, textColor=GREY)
h1 = ParagraphStyle('h1', fontName='DV-B', fontSize=17, leading=21, textColor=BURGUNDY, spaceBefore=4, spaceAfter=8)
h2 = ParagraphStyle('h2', fontName='DV-B', fontSize=11.5, leading=15, textColor=BURGUNDY, spaceBefore=9, spaceAfter=4, keepWithNext=1)
h3 = ParagraphStyle('h3', fontName='DV-B', fontSize=9.6, leading=13, spaceBefore=5, spaceAfter=3, keepWithNext=1)
bullet = ParagraphStyle('bullet', parent=body, leftIndent=12, bulletIndent=2, spaceAfter=2.5)
step = ParagraphStyle('step', parent=body, leftIndent=16, bulletIndent=0, spaceAfter=3)
cell = ParagraphStyle('cell', parent=body, fontSize=8.2, leading=11, spaceAfter=0)
cellb = ParagraphStyle('cellb', parent=cell, fontName='DV-B')
cap = ParagraphStyle('cap', parent=small, alignment=1, spaceAfter=8)


class Doc(BaseDocTemplate):
    def __init__(self, path):
        super().__init__(path, pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm, topMargin=18 * mm, bottomMargin=20 * mm,
                         title='COAMO · Manual de usuario', author='Servicio de Farmacia · Hospital Universitario de Valme',
                         subject='Manual de usuario paso a paso de la herramienta COAMO')
        frame = Frame(self.leftMargin, self.bottomMargin, self.width, self.height, id='f')
        self.addPageTemplates([PageTemplate(id='p', frames=[frame], onPage=self.decor)])

    def decor(self, canvas, doc):
        canvas.saveState()
        canvas.setFont('DV', 7)
        canvas.setFillColor(GREY)
        canvas.drawString(20 * mm, 11 * mm, IDENT)
        canvas.drawRightString(A4[0] - 20 * mm, 11 * mm, 'pág. %d' % doc.page)
        canvas.setStrokeColor(colors.HexColor('#d9cdd1'))
        canvas.line(20 * mm, 14 * mm, A4[0] - 20 * mm, 14 * mm)
        canvas.restoreState()

    def afterFlowable(self, f):
        if isinstance(f, Paragraph) and f.style.name in ('h1', 'h2'):
            level = 0 if f.style.name == 'h1' else 1
            key = 'k' + str(abs(hash(f.getPlainText())) % 10**9)
            self.canv.bookmarkPage(key)
            self.notify('TOCEntry', (level, f.getPlainText(), self.page, key))


S = []


def P(t, st=body): S.append(Paragraph(t, st))
def H1(t): S.append(PageBreak()); S.append(Paragraph(t, h1))
def H2(t): S.append(Paragraph(t, h2))
def H3(t): S.append(Paragraph(t, h3))
def B(items):
    for i in items: S.append(Paragraph(i, bullet, bulletText='•'))
def N(items):
    for n, i in enumerate(items, 1): S.append(Paragraph(i, step, bulletText='%d.' % n))
def sp(h=4): S.append(Spacer(1, h))


def box(title, text, color=INFO):
    t = Table([[Paragraph('<b>%s</b><br/>%s' % (title, text), cell)]], colWidths=[170 * mm])
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), color), ('BOX', (0, 0), (-1, -1), 0.4, colors.HexColor('#c9c2c4')),
                           ('LEFTPADDING', (0, 0), (-1, -1), 7), ('RIGHTPADDING', (0, 0), (-1, -1), 7), ('TOPPADDING', (0, 0), (-1, -1), 5), ('BOTTOMPADDING', (0, 0), (-1, -1), 5)]))
    S.append(t); sp(6)


def table(rows, widths, header=True):
    data = [[Paragraph(str(c), cellb if (header and r == 0) else cell) for c in row] for r, row in enumerate(rows)]
    t = Table(data, colWidths=[w * mm for w in widths], repeatRows=1 if header else 0)
    style = [('GRID', (0, 0), (-1, -1), 0.3, colors.HexColor('#cfc6c9')), ('VALIGN', (0, 0), (-1, -1), 'TOP'),
             ('LEFTPADDING', (0, 0), (-1, -1), 4), ('RIGHTPADDING', (0, 0), (-1, -1), 4), ('TOPPADDING', (0, 0), (-1, -1), 3), ('BOTTOMPADDING', (0, 0), (-1, -1), 3)]
    if header: style.append(('BACKGROUND', (0, 0), (-1, 0), LIGHT))
    t.setStyle(TableStyle(style)); S.append(t); sp(7)


def fig(name, caption, width=165):
    path = os.path.join(IMG, name)
    from PIL import Image as PI
    w, h = PI.open(path).size
    img = Image(path, width=width * mm, height=width * mm * h / w)
    S.append(KeepTogether([img, Paragraph(caption, cap)]))


# ───────────────────────────── Portada ─────────────────────────────
S.append(Spacer(1, 55 * mm))
S.append(Paragraph('COAMO', ParagraphStyle('t1', fontName='DV-B', fontSize=40, leading=44, textColor=BURGUNDY)))
S.append(Paragraph('Modelo CMO en coagulopatías congénitas', ParagraphStyle('t2', fontName='DV', fontSize=15, leading=20, textColor=GREY)))
S.append(Spacer(1, 12 * mm))
S.append(Paragraph('Manual de usuario paso a paso', ParagraphStyle('t3', fontName='DV-B', fontSize=22, leading=27)))
S.append(Spacer(1, 6 * mm))
S.append(Paragraph('Cómo funciona cada apartado de la herramienta: desde el primer acceso hasta la exportación de datos.', ParagraphStyle('t4', parent=body, fontSize=11, leading=15)))
S.append(Spacer(1, 40 * mm))
S.append(Paragraph(VERSION, body))
S.append(Paragraph(IDENT, small))
S.append(Spacer(1, 6 * mm))
S.append(Paragraph('Las capturas de este manual usan datos ficticios de prueba. COAMO es una base de datos seudonimizada: nunca introduzca '
                   'nombre, NHC, DNI, fecha de nacimiento ni datos de contacto de los pacientes.', small))

# ───────────────────────────── Índice ─────────────────────────────
S.append(PageBreak())
S.append(Paragraph('Índice', ParagraphStyle('idx', parent=h1)))
toc = TableOfContents()
toc.levelStyles = [ParagraphStyle('toc1', fontName='DV-B', fontSize=9.5, leading=15, leftIndent=0),
                   ParagraphStyle('toc2', fontName='DV', fontSize=8.5, leading=12, leftIndent=12, textColor=GREY)]
S.append(toc)

# ───────────────────────────── 1 ─────────────────────────────
H1('1. Qué es COAMO y a quién va dirigido')
P('COAMO es la herramienta del estudio observacional multicéntrico sobre el <b>modelo de atención farmacéutica CMO (Capacidad-Motivación-Oportunidad) '
  'en pacientes con coagulopatías congénitas</b> (hemofilia A, hemofilia B y enfermedad de von Willebrand) atendidos en consultas externas de farmacia hospitalaria. '
  'Sirve para registrar de forma ordenada y trazable lo que ocurre en cada paciente incluido durante los 12 meses de seguimiento.')
H2('Qué permite hacer')
B(['Dar de alta pacientes en cribado, verificar los criterios y el consentimiento, e incluirlos en el estudio.',
   'Registrar la visita basal (V0), las visitas de seguimiento, los contactos y la visita final (VF, a los 12 meses ±1 mes).',
   'Recoger los <b>datos clínicos</b> del protocolo en la visita basal y en la final.',
   'Realizar la <b>estratificación CMO</b> (prioridad 1, 2 o 3) y registrar las <b>actuaciones farmacéuticas</b> asociadas.',
   'Redactar la <b>evolución farmacéutica</b> de cada visita.',
   'Cumplimentar los <b>cuestionarios</b> del estudio (IEXPAC, EQ-5D-3L, EVASAF, VERITAS-PRN y VERITAS-Pro) en V0 y VF y ver su evolución.',
   'Planificar visitas en la <b>agenda</b> y exportar los datos para el análisis estadístico.'])
H2('Qué no es')
B(['No sustituye a la historia clínica. La correspondencia entre el código del estudio y el paciente se custodia en su centro, fuera de COAMO.',
   'No toma decisiones clínicas por usted: propone, avisa y calcula, pero la decisión es siempre del profesional.'])
H2('Quién ve qué: perfiles y centros')
table([['Perfil', 'Qué puede hacer'],
       ['Investigador/a de centro', 'Ve y registra datos <b>solo de su centro</b> (o centros asignados): alta de pacientes, inclusión, visitas, datos clínicos, estratificación, actuaciones, evolución y cuestionarios. '
        'Si no tiene centro asignado, no verá pacientes.'],
       ['Coordinación del estudio', 'Ve todos los centros, accede al historial de versiones de la evolución farmacéutica y a las correcciones de evaluaciones cerradas, y puede borrar registros donde la herramienta lo permite.']],
      [45, 125])
P('Hay dos tipos de centro: <b>reclutadores</b> (incluyen pacientes) y <b>consultores</b> (no incluyen pacientes). El aislamiento entre centros lo garantiza la propia base de datos, no solo la pantalla: '
  'aunque conociera la dirección de una ficha de otro centro, no podría verla.')

# ───────────────────────────── 2 ─────────────────────────────
H1('2. Acceso a la herramienta')
P('Dirección: <font name="DV-M">https://ramonmorillo.github.io/COAMO/</font>. Funciona en ordenador y en tableta con un navegador actualizado (Chrome, Edge, Firefox o Safari).')
H2('Primer acceso')
N(['La coordinación del estudio crea su cuenta y le comunica una <b>contraseña temporal</b> (por un canal distinto del correo electrónico).',
   'Entre en la dirección anterior, pulse <b>Acceso profesional</b>, escriba su correo y la contraseña temporal y pulse <b>Entrar</b>.',
   'La herramienta le obligará a elegir una <b>contraseña nueva</b>: mínimo <b>10 caracteres</b> y distinta de la temporal. Escríbala dos veces.',
   'Tras guardarla, entrará en la pantalla de <b>Inicio</b>.'])
H2('Contraseña olvidada')
N(['En la pantalla de acceso pulse <b>¿Has olvidado tu contraseña?</b>, escriba su correo y pulse <b>Enviar enlace de recuperación</b>.',
   'Abra el enlace del correo: le llevará a una página para establecer la nueva contraseña.',
   'Si el enlace "no es válido, ya se ha utilizado o ha caducado", solicite uno nuevo repitiendo el paso 1.'])
H2('Mensajes frecuentes al entrar')
table([['Mensaje', 'Qué significa y qué hacer'],
       ['Cuenta sin acceso a COAMO', 'Su cuenta existe pero no está autorizada para este estudio (por ejemplo, es una cuenta de otra aplicación). Pida el alta a la coordinación.'],
       ['Sin centros asignados', 'Su perfil está activo pero no tiene centro. Pida a la coordinación que le asigne el suyo.'],
       ['Sesión caducada', 'Vuelva a entrar. Los cambios sin guardar de la pantalla anterior no se recuperan.']],
      [55, 115])
P('Para salir, pulse <b>Cerrar sesión</b> (arriba a la derecha). Si usa un ordenador compartido, ciérrela siempre.')

# ───────────────────────────── 3 ─────────────────────────────
H1('3. Cómo está organizada la herramienta')
P('El menú superior da acceso a las secciones principales. Todo lo demás (visitas, datos clínicos, estratificación…) se abre desde la <b>ficha del paciente</b>.')
table([['Menú', 'Para qué sirve', 'Capítulo'],
       ['Inicio', 'Resumen de su centro y del cumplimiento de cuestionarios.', '4'],
       ['Pacientes', 'Lista de pacientes de su centro y acceso a cada ficha.', '5'],
       ['Nuevo paciente', 'Alta de un paciente en cribado.', '5'],
       ['Agenda', 'Calendario y listado de visitas; creación de citas.', '12'],
       ['Centros', 'Centros del estudio y formato del código de paciente.', '13'],
       ['Exportación', 'Descarga de los datos de investigación.', '14'],
       ['Proyecto', 'Marco del estudio, documentación y este manual.', '15']],
      [32, 120, 18])
H2('Ideas clave que conviene conocer desde el principio')
B(['<b>Código del estudio.</b> Cada paciente tiene un código del tipo <font name="DV-M">COAMO-n-NNNN</font> que asigna la base de datos. No contiene datos personales.',
   '<b>V0 y VF.</b> V0 es la visita basal y VF la visita final. Los datos clínicos y los cuestionarios se recogen solo en estas dos visitas.',
   '<b>«Sin registrar» no es «No».</b> En las preguntas Sí/No hay una tercera opción, <i>Sin registrar</i>. Un dato sin responder queda <b>vacío</b>: no se interpreta como «No» ni como cero, ni se imputa.',
   '<b>«No aplicable».</b> Las variables que no corresponden al diagnóstico del paciente no se piden ni cuentan como dato ausente.',
   '<b>Todo cambio queda registrado.</b> La base de datos guarda quién cambió qué y cuándo (auditoría). Las correcciones de datos cerrados piden un <b>motivo</b>.',
   '<b>Cambios sin guardar.</b> Si intenta salir de una pantalla con cambios sin guardar, la herramienta le avisa y puede quedarse o descartarlos.',
   '<b>Botones desactivados.</b> Un botón en gris indica que falta algo (un dato obligatorio, un motivo, una fecha). Suele aparecer un aviso que explica qué falta.'])

# ───────────────────────────── 4 ─────────────────────────────
H1('4. Inicio')
P('La pantalla de Inicio le saluda y resume su situación:')
B(['<b>Tu centro</b> (o <b>Centros del estudio</b> si es coordinación): centros asignados y su función (reclutador o consultor).',
   '<b>Cumplimiento de cuestionarios</b>: pacientes con V0 completa, pacientes con VF completa, porcentaje de cuestionarios completados y pares V0/VF de IEXPAC completos. Son solo recuentos; '
   'incluye un enlace para exportar los cuestionarios en CSV.',
   '<b>Estado de la herramienta</b>: qué módulos están disponibles.'])
fig('inicio.jpg', 'Figura 1. Pantalla de Inicio (datos ficticios).')

# ───────────────────────────── 5 ─────────────────────────────
H1('5. Pacientes: lista y alta en cribado')
H2('Lista de pacientes')
P('<b>Pacientes</b> muestra los pacientes seudonimizados de sus centros. Pulse un código para abrir su ficha. Si aún no hay pacientes aparece el botón <b>Nuevo paciente</b> '
  '(solo si su centro es reclutador).')
H2('Dar de alta un paciente (paso a paso)')
N(['Pulse <b>Nuevo paciente</b> en el menú.',
   'Seleccione el <b>Centro</b> (solo aparecen sus centros reclutadores).',
   'Escriba la <b>Edad</b> en años (0–120).',
   'Marque el <b>Sexo</b> y el <b>Diagnóstico</b> (hemofilia A, hemofilia B o enfermedad de von Willebrand).',
   'Compruebe el código que tendrá el paciente (se muestra con la forma <font name="DV-M">COAMO-n-NNNN</font>) y pulse <b>Dar de alta en cribado</b>.',
   '<b>Anote en el registro de su centro</b> la correspondencia entre el código y el paciente. COAMO no la guarda.'])
box('Importante', 'No escriba nombre, NHC, DNI, fecha de nacimiento ni datos de contacto en ningún campo, incluidos los de texto libre.', WARN)
P('El alta deja al paciente en estado <b>Cribado</b>. Aún <b>no</b> está incluido en el estudio: la inclusión se confirma después, verificando criterios y consentimiento (capítulo 6).')

# ───────────────────────────── 6 ─────────────────────────────
H1('6. La ficha del paciente')
P('La ficha reúne todo lo del paciente en bloques. En la cabecera aparecen el código, el diagnóstico, el sexo y la edad, y el botón <b>Agenda del paciente</b>.')
H2('6.1 Elegibilidad y consentimiento (inclusión)')
N(['En <b>Criterios de inclusión</b> marque <b>Cumple</b> / <b>No cumple</b> en cada criterio. Deben cumplirse todos: edad, diagnóstico, consentimiento informado por escrito, '
   'ausencia de condición que limite los procedimientos y seguimiento en consulta externa de farmacia hospitalaria con medicamentos de uso hospitalario.',
   'En <b>Criterios de exclusión</b> marque <b>Presente</b> / <b>Ausente</b>. No debe darse ninguno.',
   'Registre la <b>fecha del consentimiento</b>, la <b>versión del consentimiento</b> (la HIP/CI aprobada para adultos es la versión 2 de 25/09/2026) y el <b>apoyo para cumplimentar los cuestionarios</b>.',
   'Pulse <b>Guardar evaluación</b> las veces que necesite.',
   'Cuando todo esté en orden, el aviso verde indica «Cumple todos los criterios». Pulse <b>Incluir en el estudio</b>. Si falta algo, el botón está desactivado y un aviso enumera qué.'])
box('Pacientes menores de 18 años', 'Con los criterios vigentes (ELIG-v2-transition) un menor puede incluirse <b>solo si está en proceso de transición asistencial del régimen pediátrico al adulto, '
    'documentada</b>, y si consta el <b>consentimiento específico para menores</b> (el consentimiento de adultos no es aplicable). Aparecen dos preguntas adicionales para registrarlo. '
    'Si falta alguna, el paciente figura como evaluación pendiente o no elegible.')
P('Una vez que el paciente cambia de estado (incluido, no incluido…), la evaluación queda <b>cerrada</b>. Las correcciones posteriores las realiza la coordinación. '
  'La versión de criterios con la que se evaluó al paciente queda fijada y no se reevalúa retrospectivamente.')
H2('6.2 Calendario')
P('Al registrar la visita basal, la ficha calcula la <b>fecha esperada de la visita final</b> (basal + 12 meses) y su ventana (±1 mes). Avisa cuando faltan 30 días o menos, cuando ya pasó la fecha, '
  'y si la visita final se realizó fuera de ventana (conserva la fecha real).')
H2('6.3 Visitas y contactos')
P('Solo se pueden registrar visitas cuando el paciente está <b>Incluido</b>. Empiece siempre por la visita basal.')
N(['En <b>Registrar visita o contacto</b> elija el <b>tipo</b>: visita basal, de seguimiento, final o contacto asistencial (la herramienta solo ofrece los tipos que proceden).',
   'Indique la <b>fecha</b>, el <b>estado</b> (Realizada o Programada), la <b>modalidad</b> (presencial, telefónica, videollamada o plataforma digital) y si estaba <b>programada</b>.',
   'Pulse <b>Registrar</b>.'])
P('En la tabla de visitas puede <b>cambiar la fecha</b> (se guarda al salir del campo) y el <b>estado</b>: Programada, Realizada, No realizada o Anulada. Una visita anulada no admite datos.')
P('Para cada visita <b>Realizada</b> aparecen enlaces a lo que se puede registrar en ella:')
table([['Enlace', 'Qué abre', 'Capítulo'],
       ['Datos clínicos', 'Solo en visita basal y final.', '7'],
       ['Estratificación CMO', 'En cualquier visita realizada.', '8'],
       ['Actuaciones AF', 'Actuaciones farmacéuticas de la visita.', '9'],
       ['Evolución farmacéutica', 'Texto de evolución de la visita.', '10']],
      [45, 105, 20])
H2('6.4 Cuestionarios')
P('La tarjeta <b>Cuestionarios y resultados comunicados por el paciente</b> muestra, para V0 y VF, el estado de cada instrumento y permite abrirlos o ver su evolución (capítulo 11).')
H2('6.5 Estado en el estudio')
B(['Cuando la visita final está hecha, pulse <b>Marcar seguimiento completado</b>.',
   'Para una salida anticipada, elija en <b>Salida del estudio</b> el estado (no incluido, retirado o pérdida de seguimiento), seleccione el <b>motivo</b> y pulse <b>Aplicar</b>. La herramienta pide confirmación.'])
P('Los motivos de salida que aparecen son provisionales (el protocolo no los define) y están pendientes de validación por el investigador principal.', small)

# ───────────────────────────── 7 ─────────────────────────────
H1('7. Datos clínicos (visitas basal y final)')
P('Se abren desde la visita realizada (enlace <b>Datos clínicos</b>). El formulario se adapta al diagnóstico: solo muestra las variables aplicables a hemofilia o a enfermedad de von Willebrand.')
fig('datos_clinicos.jpg', 'Figura 2. Variables clínicas y de tratamiento con campos complementarios (datos ficticios).')
H2('Secciones')
table([['Sección', 'Qué se registra'],
       ['Datos antropométricos', 'Peso (kg) y altura (en <b>metros</b>, p. ej. 1,75). El IMC lo calcula la base de datos.'],
       ['Variables sociosanitarias', 'Nivel de estudios, situación laboral, actividad física y acceso a tecnologías de la información y comunicación.'],
       ['Variables clínicas', 'Años desde el diagnóstico, enfermedad infecciosa por hemoderivados, tasa anualizada de sangrados, tasa anualizada de sangrados articulares (hemofilia), artropatía hemofílica y articulación diana (hemofilia); '
        'sangrados mucocutáneos y anemia/ferropenia (von Willebrand; definición provisional pendiente de confirmar).'],
       ['Tratamiento', 'Agente hemostático (principio activo o nombre comercial) y polifarmacia.'],
       ['Registro de dispensaciones', 'Dispensaciones recogidas y previstas de los últimos 12 meses; el porcentaje se calcula solo.']],
      [48, 122])
H2('Campos complementarios que aparecen al responder «Sí»')
P('Cuatro variables despliegan, <b>justo debajo</b>, un campo opcional de detalle. Aparece al marcar <b>Sí</b> y se oculta con <b>No</b> o <b>Sin registrar</b>, sin recargar la página.')
table([['Si responde «Sí» en…', 'Aparece…', 'Formato'],
       ['Enfermedad infecciosa por hemoderivados', 'Enfermedad o enfermedades infecciosas', 'Texto (varias, hasta 300 caracteres)'],
       ['Artropatía hemofílica (solo hemofilia)', 'Articulación o articulaciones afectadas', 'Texto (varias, hasta 300 caracteres)'],
       ['Polifarmacia', 'Número de medicamentos', 'Número entero ≥ 1'],
       ['Sangrados mucocutáneos (solo von Willebrand)', 'Localización o localizaciones', 'Texto (varias, hasta 300 caracteres)']],
      [62, 58, 50])
B(['Son <b>opcionales</b>: puede guardar sin rellenarlos.',
   'Puede escribir varias entradas separadas por «;» o comas (p. ej. «rodilla derecha; tobillo izquierdo»). Los espacios y saltos de línea sobrantes se limpian al guardar.',
   '<b>Número de medicamentos</b>: solo enteros positivos (sin decimales, signos ni letras). La polifarmacia se define en el protocolo como ≥5 medicamentos concurrentes: si marca «Sí» con menos de 5, '
   'la herramienta muestra un <b>aviso</b>, pero <b>le deja guardar</b>; la decisión es suya.',
   'Si cambia la respuesta de «Sí» a «No» y ya había un detalle guardado, un aviso en pantalla se lo recuerda y, al guardar, la herramienta pide <b>confirmación</b> porque el detalle se vaciará. '
   'El valor anterior no se pierde: queda en el registro de auditoría. Si vuelve a marcar «Sí» antes de guardar, el texto se recupera.'])
H2('Datos históricos')
P('Algunas variables se retiraron del formulario (simplificación del 09/12/2026) o no corresponden a su diagnóstico. Sus valores ya registrados <b>no se borran</b>: se muestran en solo lectura '
  '(«Datos registrados anteriormente» o «Datos históricos de variables retiradas») y se incluyen en la exportación.')
H2('Guardar')
P('Pulse <b>Guardar datos clínicos</b>. Si hay algún valor no válido (por ejemplo, una altura escrita en centímetros), un aviso en rojo indica qué corregir y no se guarda nada hasta corregirlo. Al volver a abrir la visita verá los valores guardados.')

# ───────────────────────────── 8 ─────────────────────────────
H1('8. Estratificación CMO')
P('La estratificación asigna al paciente una <b>prioridad</b> (1 = más alta, 3 = más baja) con el modelo SEFH de coagulopatías congénitas. Se abre desde la visita realizada (<b>Estratificación CMO</b>) y puede hacerse en cualquier visita.')
fig('estratificacion_1.jpg', 'Figura 3. Cabecera de la estratificación (datos ficticios).')
H2('Cómo se hace, paso a paso')
N(['Lea el aviso inicial: indica si es la estratificación <b>basal</b> (define la prioridad del análisis del estudio) o una <b>reestratificación</b> (se registra aparte y no sustituye a la basal).',
   'Si hay datos clínicos registrados, la herramienta <b>propone respuestas</b> desde ellos. <b>Revíselas y confírmelas o corríjalas</b>; si no hay datos clínicos, conteste todas las preguntas.',
   'Responda las 23 variables, agrupadas en cuatro dimensiones: <b>demográfica, clínica, de tratamiento y sociosanitaria</b>. Cada opción muestra sus puntos entre paréntesis.',
   'Las preguntas sin responder <b>no cuentan como 0</b>: el nivel solo se asigna cuando lo que falta no puede cambiarlo. Si queda sin determinar, complete las preguntas que pueden modificarlo.',
   'Mire el bloque <b>Resultado</b>: puntuación, nivel según el modelo y periodicidad de valoración orientativa.',
   'Si, a su juicio profesional, el paciente debe estar en un nivel superior, use <b>Elevar el nivel</b> e indique el <b>motivo</b> (obligatorio, mínimo 5 caracteres). Solo se puede elevar, nunca bajar.',
   'En una <b>reestratificación</b> escriba también el <b>motivo de la reestratificación</b> (p. ej., cambio de tratamiento o de situación clínica).',
   'Pulse <b>Guardar borrador</b> para seguir más tarde o <b>Confirmar estratificación</b> para cerrarla. El botón de confirmar se activa cuando no falta ningún requisito (se listan bajo «Para confirmar falta»).'])
fig('estratificacion_2.jpg', 'Figura 4. Resultado, elevación de nivel, motivo y botones de guardado.')
H2('Cómo se interpreta el resultado')
table([['Puntuación', 'Prioridad', 'Periodicidad de valoración orientativa'],
       ['Menos de 20', 'Prioridad 3', 'Cada 12 meses'],
       ['20 a 27', 'Prioridad 2', 'Cada 6 meses'],
       ['28 o más', 'Prioridad 1', 'Mensual']],
      [40, 40, 90])
B(['La terapia génica u otra terapia avanzada sitúa al paciente en <b>Prioridad 1</b> sea cual sea la puntuación.',
   'Para menores en transición asistencial, la edad no puntúa y la transición suma puntos según el modelo; la herramienta la propone desde la elegibilidad, sin pedir el dato dos veces.',
   'Una estratificación confirmada puede <b>corregirse</b> con el botón <b>Corregir</b>, indicando el motivo; la corrección queda auditada.',
   'La prioridad de la última estratificación completada se usa en la agenda y en las actuaciones farmacéuticas.'])
box('Cuidado', 'En «Adherencia» el modelo no fija un umbral: es un <b>juicio del farmacéutico</b>. La herramienta muestra al lado ayudas (porcentaje de dispensaciones, resultados de cuestionarios) que <b>no puntúan</b>.', WARN)

# ───────────────────────────── 9 ─────────────────────────────
H1('9. Actuaciones farmacéuticas')
P('Se abren desde la visita realizada (<b>Actuaciones AF</b>). Permiten documentar las actuaciones de atención farmacéutica del catálogo del modelo CMO (Tablas 5, 6 y 7, acumulativas según la prioridad).')
H2('Qué verá')
B(['<b>Prioridad CMO y actuaciones recomendadas</b>: la prioridad vigente (de la última estratificación completada hasta esa visita). Si no hay estratificación, se puede igualmente registrar actuaciones del catálogo o adicionales.',
   'Actuaciones agrupadas por <b>dominio</b>. Que una actuación aparezca como recomendada <b>no</b> significa que se haya hecho: solo cuenta lo que usted registre como <b>realizada</b>, con su fecha.',
   '<b>Otras actuaciones del catálogo</b> (no recomendadas para esa prioridad) en un desplegable, y <b>Añadir actuación adicional</b> (fuera del catálogo).',
   '<b>Actuaciones pendientes de visitas anteriores</b> y un <b>historial</b> de visitas previas (solo lectura).'])
H2('Registrar, planificar o anular')
table([['Acción', 'Qué hace'],
       ['Registrar como realizada', 'La actuación ya se ha hecho. Indique la fecha de realización (no futura).'],
       ['Planificar', 'La deja <b>prevista</b> para la fecha indicada. No cuenta como realizada, queda pendiente en esta y en las siguientes visitas y podrá documentar su realización más adelante. No cambia la prioridad.'],
       ['Marcar como realizada / Documentar realización', 'Convierte una actuación prevista en realizada, con su fecha (en la visita donde se hace).'],
       ['Guardar seguimiento', 'Guarda una nota de seguimiento de la actuación.'],
       ['Anular', 'Pide confirmación. El registro se conserva como anulado y podrá registrarse de nuevo.']],
      [52, 118])
P('Si la visita está <b>anulada</b> no se registran actuaciones. Si el aviso indica que la planificación no está disponible todavía, la base de datos aún no tiene activada esa función: consulte con la coordinación.', small)

# ───────────────────────────── 10 ─────────────────────────────
H1('10. Evolución farmacéutica')
P('Se abre desde la visita realizada (<b>Evolución farmacéutica</b>). Es un texto libre asociado a la visita: evolución clínica y farmacoterapéutica.')
N(['Escriba la evolución en el cuadro de texto (hay un contador de caracteres).',
   'Pulse <b>Guardar evolución</b>.',
   'Pulse el botón de copiar para generar el <b>texto para la historia clínica</b>. Revíselo antes de pegarlo: incluye fecha, tipo y modalidad de la visita, la estratificación completada en esa visita, la valoración '
   'y las actuaciones registradas como realizadas. <b>No incluye el código del estudio ni identificadores.</b>'])
B(['Guarde antes de copiar: el texto copiado es siempre el guardado en la base de datos.',
   'Cada cambio se guarda con autor y fecha y se conservan las versiones anteriores (la coordinación puede consultarlas).',
   '<b>No escriba nombre, NHC, DNI ni teléfonos.</b>'])

# ───────────────────────────── 11 ─────────────────────────────
H1('11. Cuestionarios y resultados comunicados por el paciente')
P('El estudio usa cinco instrumentos, en la visita basal (V0) y en la final (VF):')
table([['Instrumento', 'Qué mide', 'Notas'],
       ['IEXPAC', 'Experiencia del paciente crónico con la atención (PREM). Variable principal del estudio.', 'En V0 se administra antes de aplicar el modelo CMO. Los ítems 12-15 solo se responden si se cumple su condición.'],
       ['EQ-5D-3L', 'Calidad de vida relacionada con la salud: 5 dimensiones y escala visual (EVA 0-100).', 'Dos modalidades con texto propio: autoadministrado o por entrevista con un profesional.'],
       ['EVASAF', 'Percepción de la atención farmacéutica.', 'Incluye un apartado de comentarios.'],
       ['VERITAS-PRN', 'Adherencia en tratamiento a demanda.', 'Orientativo; no se impone.'],
       ['VERITAS-Pro', 'Adherencia en profilaxis.', 'Orientativo; no se impone.']],
      [28, 80, 62])
fig('cuestionario.jpg', 'Figura 5. Formulario de un cuestionario: fecha, origen del dato, modalidad y progreso (datos ficticios).')
H2('Cumplimentar un cuestionario, paso a paso')
N(['En la ficha del paciente, tarjeta de cuestionarios, pulse el instrumento de la visita (V0 o VF). No se registran cuestionarios en una visita anulada.',
   'Indique la <b>fecha de administración</b> (no puede ser futura) y el <b>origen del dato</b>: cumplimentado directamente en la aplicación o transcrito desde el formulario en papel.',
   'Elija la <b>modalidad de administración</b> (autoadministrado, autoadministrado con ayuda o administrado por profesional; según el instrumento).',
   'Responda. La barra de progreso muestra cuántas preguntas lleva. Una pregunta sin responder queda como <b>«Sin responder»</b>; para deshacer una respuesta use <b>Borrar respuesta</b>.',
   'Pulse <b>Guardar borrador</b> para seguir más tarde, o <b>Guardar y marcar como completado</b>. Si está incompleto, la herramienta avisa antes de completar.',
   'Verá la <b>puntuación calculada</b> bajo el cuestionario (solo si está completo; no se imputan respuestas ausentes).'])
H2('Si no procede o no se pudo hacer')
P('En el bloque <b>¿No procede o no se ha podido realizar?</b> elija «No aplicable» o «No realizado», seleccione el <b>motivo</b> (si es «otro», descríbalo) y pulse <b>Registrar como…</b>. '
  'Para ello el cuestionario no debe tener respuestas guardadas (la herramienta pide confirmación para borrarlas).')
H2('Corregir un cuestionario completado')
P('Pulse <b>Corregir cuestionario completado</b>, modifique y guarde indicando el <b>motivo de la corrección</b>. Queda registrado con su autor y se incrementa el número de revisión; la coordinación puede ver el historial.')
H2('EQ-5D-3L: las dos modalidades')
B(['Elija <b>primero</b> la modalidad: <b>autoadministrado</b> (el paciente lee y marca) o <b>por entrevista con profesional</b> (usted lee las preguntas al paciente). Cada una muestra su <b>propio texto oficial</b> en español para España; no se mezclan.',
   'Una vez que hay respuestas, la modalidad no se puede cambiar.',
   'Se registran las cinco dimensiones (movilidad, cuidado personal, actividades cotidianas, dolor/malestar, ansiedad/depresión), cada una con tres niveles, y la EVA de 0 a 100 (el 0 es un valor válido).',
   'Con las cinco dimensiones respondidas, la herramienta genera el <b>perfil de cinco dígitos</b>. <b>No se calcula un índice de utilidad</b>: no hay tarifa de valoración aprobada para el estudio. Tampoco se suman las dimensiones.',
   'Es el instrumento EQ-5D-<b>3L</b> (tres niveles), no el 5L. El texto es propiedad de la EuroQol Research Foundation.'])
H2('Instrumentos VERITAS')
P('Antes de abrir VERITAS-PRN o VERITAS-Pro, la herramienta muestra avisos <b>orientativos</b> según el régimen de tratamiento registrado en los datos clínicos (a demanda o profilaxis), el diagnóstico y el tipo de terapia. '
  'Nunca impiden su uso: la decisión es del profesional. En VERITAS, <b>una puntuación mayor indica menor adherencia</b> (rango 24–120).')
H2('Evolución V0–VF')
P('Desde la ficha, <b>Evolución V0–VF</b> reúne: un resumen, los cuestionarios pendientes o no completados, un <b>gráfico por escala</b>, tablas de resultados y las respuestas individuales. '
  'La diferencia (VF − V0) solo se calcula cuando ambas mediciones están completas; avisa si cambian la modalidad, la versión o el origen del dato entre V0 y VF. '
  'El botón <b>Imprimir / guardar PDF</b> genera un resumen individual.')
fig('evolucion_cuestionarios.jpg', 'Figura 6. Evolución gráfica por instrumento (datos ficticios; «sin dato» indica medición ausente).')
H2('Versiones imprimibles')
P('En <b>Proyecto → Documentación y cuestionarios</b> hay una versión imprimible (PDF) de los instrumentos que lo permiten, para usar en papel y transcribir después. El EQ-5D-3L se usa con los documentos oficiales de EuroQol.')

# ───────────────────────────── 12 ─────────────────────────────
H1('12. Agenda')
P('La agenda muestra las visitas del estudio por día y en un listado de seguimiento.')
fig('agenda.jpg', 'Figura 7. Agenda: filtros, calendario, creación de cita y listado (datos ficticios).')
H2('Cómo usarla')
B(['<b>Filtros</b>: por paciente, por periodo (mes visible u otros) y por estado (Programada, Programada vencida, Realizada, No realizada, Anulada). <b>Limpiar filtros</b> los restablece.',
   '<b>Calendario</b>: pulse un día para ver sus citas; los botones ‹ › cambian de mes o de día y <b>Hoy</b> vuelve al día actual. Los colores indican el estado.',
   '<b>Listado de seguimiento</b>: fecha, paciente, visita, modalidad, estado y <b>prioridad CMO vigente</b>; el enlace <b>Abrir</b> lleva a la ficha.',
   '<b>Imprimir listado</b> imprime el listado actual.'])
H2('Crear una cita')
N(['Seleccione el día en el calendario.',
   'En <b>Crear cita para este día</b> elija el <b>paciente incluido</b>. La herramienta sugiere el <b>tipo de visita</b> según las visitas ya registradas y la ventana de la final.',
   'Elija la <b>modalidad</b> y pulse <b>Crear cita</b>.',
   'Debajo aparece la <b>periodicidad orientativa</b> según la prioridad CMO del paciente (P1 cada mes, P2 cada 6 meses, P3 cada 12 meses) y la próxima fecha sugerida, con un enlace para ir a ella.'])
P('La cita se crea como visita <b>programada</b> y aparece en la ficha del paciente. Si la fecha ya pasó, figura como <b>«Programada vencida»</b> hasta que cambie su estado en la ficha '
  '(Realizada, No realizada o Anulada) o corrija la fecha si se hizo otro día. La herramienta avisa si hay un conflicto (por ejemplo, una segunda visita basal).')

# ───────────────────────────── 13 ─────────────────────────────
H1('13. Centros')
P('<b>Centros</b> lista los centros a los que está asignado/a (la coordinación ve todos). Para cada uno muestra su función (reclutador o consultor) y el <b>formato del código de paciente</b> '
  '(<font name="DV-M">COAMO-n-NNNN</font>). La coordinación ve además el número de profesionales y el estado (activo/inactivo). Es una pantalla de consulta: no se editan centros desde aquí.')

# ───────────────────────────── 14 ─────────────────────────────
H1('14. Exportación de datos de investigación')
P('Permite descargar los datos del estudio para su análisis estadístico. La descarga <b>solo incluye lo que su perfil puede ver</b>: investigadores, sus centros; coordinación, todos.')
fig('exportacion.jpg', 'Figura 8. Pantalla de exportación (datos ficticios).')
H2('Paso a paso')
N(['Entre en <b>Exportación</b>.',
   'Elija el <b>formato de los CSV</b>: <b>Estándar</b> (coma y punto decimal; para SPSS, R o Stata) o <b>Excel España</b> (punto y coma y coma decimal).',
   'Pulse <b>Exportar y descargar</b> y espere: se muestra el progreso.',
   'Se descarga un <b>ZIP verificado</b>. Si hay algún problema (faltan filas, cambian datos durante la lectura…), la exportación se cancela y no se descarga nada; repítala cuando nadie esté registrando datos.'])
H2('Qué contiene el ZIP')
B(['<b>raw/</b>: las tablas íntegras (centros, pacientes, inclusión, visitas, datos clínicos, cuestionarios, estratificaciones, evolución farmacéutica y actuaciones).',
   '<b>analisis/</b>: formatos largo (por visita) y ancho (por paciente con V0/VF), evolución longitudinal, ítems de cuestionarios y respuestas de estratificación.',
   'Diccionario de variables, ficheros de sintaxis para SPSS (.sps), Excel, JSON y un manifiesto con huellas para comprobar la integridad.'])
box('Reglas de los datos exportados', 'Dato ausente = celda vacía, <b>nunca 0 ni −999</b>. Las puntuaciones son las calculadas por la base de datos. Las fechas exactas y el centro pueden actuar como '
    'cuasiidentificadores: custodie los ficheros según el plan de protección de datos del estudio.', WARN)
P('En la misma pantalla, <b>Abrir exportación de cuestionarios</b> descarga CSV sueltos centrados en cuestionarios (formato ancho, IEXPAC emparejado y diccionario).')

# ───────────────────────────── 15 ─────────────────────────────
H1('15. Proyecto: marco y documentación')
P('<b>Proyecto</b> contiene el marco del estudio (comité, nº de registro del dictamen del CEIm, versión de la HIP/CI aprobada e investigador principal), la <b>documentación del estudio</b> '
  '(con su estado y custodia) y la <b>biblioteca de cuestionarios</b> con versión, momento de uso, referencia, instrucciones de puntuación y versión imprimible cuando existe.')
P('Prevalece siempre la documentación aprobada por el CEIm. Los documentos del estudio (protocolo, HIP/CI) no se publican en la herramienta: los custodia el promotor. '
  'Aquí encontrará también este manual, que puede descargar y consultar siempre que lo necesite.')

# ───────────────────────────── 16 ─────────────────────────────
H1('16. Flujo recomendado y resolución de problemas')
H2('Resumen: qué hacer con cada paciente')
table([['Momento', 'Qué hacer', 'Dónde'],
       ['Cribado', 'Alta del paciente; anotar el código en el registro del centro.', 'Nuevo paciente'],
       ['Inclusión', 'Verificar criterios y consentimiento; incluir.', 'Ficha → Elegibilidad'],
       ['Visita basal (V0)', 'Registrar la visita; IEXPAC antes de aplicar el modelo CMO; datos clínicos; estratificación; actuaciones; evolución; resto de cuestionarios.', 'Ficha → Visitas'],
       ['Seguimiento', 'Citas según prioridad CMO; reestratificar si cambia el tratamiento o la situación; actuaciones y evolución.', 'Agenda / Ficha'],
       ['Visita final (VF)', 'A los 12 meses ±1 mes: datos clínicos, estratificación, cuestionarios y evolución; marcar seguimiento completado.', 'Ficha'],
       ['Análisis', 'Exportar el paquete de datos (coordinación o investigadores).', 'Exportación']],
      [32, 104, 34])
H2('Problemas habituales')
table([['Situación', 'Causa probable y solución'],
       ['No veo a un paciente', 'Pertenece a otro centro o su perfil no tiene centro asignado. Consulte con la coordinación.'],
       ['No puedo incluir al paciente', 'Faltan criterios o el consentimiento. El aviso «Aún no se puede incluir» lista exactamente qué falta.'],
       ['No puedo registrar visitas', 'El paciente aún no está «Incluido» o la visita está anulada.'],
       ['No aparecen «Datos clínicos» en una visita', 'Solo existen en visitas basal y final, y la visita debe estar «Realizada».'],
       ['No puedo confirmar la estratificación', 'Falta un dato que puede cambiar el nivel o un motivo obligatorio: mire «Para confirmar falta».'],
       ['No aparecen los campos de detalle (infección, articulaciones…)', 'Marque «Sí» en la variable principal. Si hay un aviso de «campos complementarios pendientes de activar», avise a la coordinación.'],
       ['El EQ-5D-3L no me deja responder', 'Elija primero la modalidad de administración.'],
       ['Un botón está en gris', 'Falta un dato, fecha o motivo; lea los avisos de la pantalla.'],
       ['Perdí un cambio al salir', 'Los cambios sin guardar no se recuperan. Guarde antes de salir; la herramienta avisa si intenta salir sin guardar.']],
      [58, 112])
H2('Buenas prácticas de protección de datos')
B(['Nunca escriba identificadores (nombre, NHC, DNI, teléfono, fecha de nacimiento) en ningún campo, incluidos los de texto libre.',
   'Cierre la sesión en ordenadores compartidos y no comparta su contraseña.',
   'Custodie los ficheros exportados según el plan de protección de datos del estudio.'])

# ───────────────────────────── 17 ─────────────────────────────
H1('17. Aspectos pendientes de definición y glosario')
H2('Aspectos todavía provisionales')
B(['Los <b>motivos de salida del estudio</b> son provisionales (el protocolo no los define).',
   'Las variables de von Willebrand <b>sangrados mucocutáneos</b> y <b>anemia/ferropenia</b> tienen una definición provisional pendiente de confirmar por el investigador principal.',
   'En IEXPAC, el uso de los ítems condicionados 12-15 en la puntuación está pendiente de definición.',
   'El EQ-5D-3L no calcula índice de utilidad (sin tarifa aprobada). La autorización de uso y digitalización de EuroQol la gestiona el investigador principal.',
   'La validación de la versión española de VERITAS no está acreditada en la documentación aportada.'])
H2('Glosario')
table([['Término', 'Significado'],
       ['CMO', 'Modelo Capacidad-Motivación-Oportunidad de atención farmacéutica.'],
       ['V0 / VF', 'Visita basal / visita final (12 meses ±1 mes).'],
       ['Estratificación', 'Asignación de prioridad 1, 2 o 3 según la puntuación del modelo y el juicio profesional.'],
       ['Seudonimización', 'El paciente se identifica solo por un código; la correspondencia con su identidad la custodia el centro.'],
       ['Auditoría', 'Registro automático de quién cambió qué y cuándo.'],
       ['PROM / PREM', 'Resultados / experiencias comunicados por el paciente (cuestionarios).'],
       ['EVA', 'Escala visual analógica (0-100) del EQ-5D-3L.'],
       ['ABR', 'Tasa anualizada de sangrados.'],
       ['HIP/CI', 'Hoja de información al paciente y consentimiento informado.'],
       ['CEIm', 'Comité de Ética de la Investigación con medicamentos.']],
      [38, 132])
P('¿Dudas o incidencias? Contacte con la coordinación del estudio.')

if __name__ == '__main__':
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    Doc(OUT).multiBuild(S)
    print('OK', OUT, os.path.getsize(OUT), 'bytes')
