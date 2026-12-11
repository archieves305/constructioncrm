import React from "react";
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { KNU_LETTERHEAD, type ProposalDoc } from "@/lib/bid-estimates/proposal-doc";

/** The bid proposal a GC receives, drawn from a ProposalDoc and nothing else. */
const ACCENT = "#1f3a5f";
const RULE = "#cbd5e1";
const s = StyleSheet.create({
  page: { paddingTop: 36, paddingBottom: 54, paddingHorizontal: 46, fontSize: 9.5, fontFamily: "Helvetica", color: "#111827" },
  // Not on the page: a page-wide lineHeight makes react-pdf drop the fixed footer.
  body: { fontSize: 9.5, lineHeight: 1.35 },
  company: { fontSize: 17, lineHeight: 1.2, fontFamily: "Helvetica-Bold", color: ACCENT, textAlign: "center" },
  center: { textAlign: "center" },
  small: { fontSize: 8, lineHeight: 1.35, color: "#475569" },
  rule: { borderBottomWidth: 1.5, borderBottomColor: ACCENT, marginTop: 6, marginBottom: 8 },
  title: { fontSize: 14, lineHeight: 1.3, fontFamily: "Helvetica-Bold", textAlign: "center", marginBottom: 6 },
  grid: { flexDirection: "row", marginBottom: 8 },
  cell: { flex: 1, borderWidth: 1, borderColor: RULE, padding: 6 },
  box: { borderWidth: 1, borderColor: RULE, padding: 6, marginBottom: 8 },
  h: { fontSize: 10.5, lineHeight: 1.3, fontFamily: "Helvetica-Bold", color: ACCENT, marginTop: 9, marginBottom: 3 },
  bold: { fontFamily: "Helvetica-Bold" },
  p: { marginBottom: 3 },
  bullet: { flexDirection: "row", marginBottom: 2 },
  dot: { width: 10 },
  grow: { flex: 1 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: RULE, paddingVertical: 2.5 },
  amount: { width: 92, textAlign: "right" },
  total: { borderWidth: 1, borderColor: ACCENT, padding: 7, marginTop: 4, marginBottom: 2 },
  totalAmount: { fontSize: 14, lineHeight: 1.3, fontFamily: "Helvetica-Bold" },
  signRow: { flexDirection: "row", marginTop: 8 },
  sign: { flex: 1, marginRight: 18 },
  line: { borderBottomWidth: 0.8, borderBottomColor: "#334155", height: 20, marginBottom: 2 },
  footer: { position: "absolute", bottom: 24, left: 46, right: 46, textAlign: "center", fontSize: 7.5, color: "#64748b" },
});

const H = ({ children }: { children: string }) => <Text style={s.h} minPresenceAhead={34}>{children}</Text>;
const Bullets = ({ items }: { items: string[] }) => <>{items.map((t, i) => <View key={i} style={s.bullet} wrap={false}><Text style={s.dot}>•</Text><Text style={s.grow}>{t}</Text></View>)}</>;
const Titled = ({ items }: { items: { title: string; text: string }[] }) => <>{items.map((x, i) => <Text key={i} style={s.p}><Text style={s.bold}>{x.title}</Text>{x.text ? `. ${x.text}` : ""}</Text>)}</>;

export function BidProposalDocument({ d }: { d: ProposalDoc }) {
  return (
    <Document title={`Bid proposal ${d.number}`} author={KNU_LETTERHEAD.company}>
      <Page size="LETTER" style={s.page}>
        <View style={s.body}>
        <Text style={s.company}>{KNU_LETTERHEAD.company}</Text>
        <Text style={[s.center, s.bold]}>{d.tagline}</Text>
        <Text style={[s.center, s.small]}>{KNU_LETTERHEAD.licenses}</Text>
        <Text style={[s.center, s.small]}>{KNU_LETTERHEAD.address}</Text>
        <View style={s.rule} />
        <Text style={s.title}>BID PROPOSAL</Text>
        <View style={s.grid}>
          <View style={[s.cell, { marginRight: 6 }]}><Text style={s.bold}>To</Text>{d.to.map((t, i) => <Text key={i}>{t}</Text>)}</View>
          <View style={s.cell}><Text style={s.bold}>Proposal {d.number}</Text><Text>{d.date}</Text><Text>{d.validity}</Text><Text>{d.trade}</Text></View>
        </View>
        <View style={s.box}><Text style={s.bold}>Project</Text>{d.project.map((t, i) => <Text key={i}>{t}</Text>)}</View>
        <Text style={s.p}>{d.greeting}</Text>
        <Text style={s.p}>{d.intro}</Text>

        <H>Lump sum price</H>
        <View style={s.total} wrap={false}><Text style={s.totalAmount}>{d.total}</Text><Text>{d.totalWords}</Text></View>
        {d.introductory && (
          <View wrap={false}>
            <H>Introductory discount</H>
            {[["Standard price", d.introductory.standard], ["Introductory discount", d.introductory.discount], ["Price of this proposal", d.introductory.net]].map(([a, b]) => <View key={a} style={s.row}><Text style={s.grow}>{a}</Text><Text style={s.amount}>{b}</Text></View>)}
          </View>
        )}
        {d.breakdown.length > 0 && <><H>Price breakdown</H>{d.breakdown.map((b, i) => <View key={i} style={s.row} wrap={false}><Text style={[s.grow, ...(i === d.breakdown.length - 1 ? [s.bold] : [])]}>{b.item}</Text><Text style={[s.amount, ...(i === d.breakdown.length - 1 ? [s.bold] : [])]}>{b.amount}</Text></View>)}</>}
        <H>Scope of work</H><Titled items={d.scope} />
        <H>Included</H><Bullets items={d.inclusions} />
        <H>Not included</H><Bullets items={d.exclusions} />
        {d.unitPrices.length > 0 && <><H>Unit prices</H>{d.unitPrices.map((u, i) => <View key={i} style={s.row} wrap={false}><Text style={s.grow}>{u.item}</Text><Text style={{ width: 70 }}>{u.unit}</Text><Text style={{ width: 150, textAlign: "right" }}>{u.price}</Text></View>)}</>}
        {d.alternates.length > 0 && <><H>Alternates</H><Titled items={d.alternates} /></>}
        <H>Clarifications</H><Titled items={d.clarifications} />
        <H>Payment schedule</H>
        {d.payments.map((p, i) => <View key={i} style={s.row} wrap={false}><Text style={s.grow}>{p.milestone}</Text><Text style={{ width: 50, textAlign: "right" }}>{p.percent}</Text><Text style={s.amount}>{p.amount}</Text></View>)}
        <H>Terms</H><Text style={s.p}>{d.terms}</Text><Text style={s.p}>{d.warranty}</Text>
        <View wrap={false}>
          <Text style={s.h}>Acceptance</Text>
          <Text>The price, scope and terms above are accepted. KNU is authorized to proceed.</Text>
          <View style={s.signRow}>
            <View style={s.sign}><View style={s.line} /><Text style={s.small}>Contractor: signature, name, title, date</Text></View>
            <View style={[s.sign, { marginRight: 0 }]}><View style={s.line} /><Text style={s.small}>{KNU_LETTERHEAD.company}: signature, name, title, date</Text></View>
          </View>
        </View>
        </View>
        <Text style={s.footer} fixed render={({ pageNumber, totalPages }) => `${KNU_LETTERHEAD.company} · Proposal ${d.number} · Page ${pageNumber} of ${totalPages}`} />
      </Page>
    </Document>
  );
}

export const renderBidProposalPdf = (d: ProposalDoc): Promise<Buffer> => renderToBuffer(<BidProposalDocument d={d} />);
