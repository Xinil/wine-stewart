import { useMemo, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import type { ImportPreviewRow, ImportWinesResponse } from "@wine-stewart/shared";
import {
  Badge,
  Banner,
  Body,
  Button,
  Card,
  Chip,
  Muted,
  Row,
  Screen,
  SectionTitle,
  TextField,
  Title,
} from "../components/ui";
import { errorMessage } from "../lib/api-client";
import { useAuth } from "../lib/auth-context";
import { delimiterLabel, parseDelimited, type ParsedTable } from "../lib/delimited";
import { wineLabel } from "../lib/format";
import { useImportWines } from "../lib/queries";
import { theme } from "../theme";

export default function ImportScreen() {
  const router = useRouter();
  const { status, activeMembership } = useAuth();
  const importWines = useImportWines();

  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedTable | null>(null);
  const [preview, setPreview] = useState<ImportWinesResponse | null>(null);
  const [result, setResult] = useState<ImportWinesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [producerSplit, setProducerSplit] = useState<"whole" | "firstWord">("whole");

  const canWrite = activeMembership ? activeMembership.role !== "viewer" : false;

  const sample = useMemo(
    () => (parsed ? parsed.rows.slice(0, 6) : []),
    [parsed]
  );

  if (status === "loading") return null;
  if (status !== "authenticated") return <Redirect href="/login" />;

  const read = (value: string, name?: string, split: "whole" | "firstWord" = producerSplit) => {
    setText(value);
    setError(null);
    setResult(null);
    if (name !== undefined) setFileName(name);

    const table = parseDelimited(value);
    if (table.rows.length === 0) {
      setParsed(null);
      setPreview(null);
      setError("No data rows found — is this the right file?");
      return;
    }
    setParsed(table);
    setPreview(null);
    importWines.mutate(
      { rows: table.rows, dryRun: true, producerSplit: split },
      {
        onSuccess: (data) => setPreview(data),
        onError: (err) => setError(errorMessage(err)),
      }
    );
  };

  const pickFile = () => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".csv,.tsv,.txt,text/csv,text/tab-separated-values";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => read(String(reader.result ?? ""), file.name);
      reader.readAsText(file);
    };
    input.click();
  };

  const commit = () => {
    if (!parsed) return;
    setError(null);
    importWines.mutate(
      { rows: parsed.rows, dryRun: false, producerSplit },
      {
        onSuccess: (data) => {
          setResult(data);
          setPreview(data);
        },
        onError: (err) => setError(errorMessage(err)),
      }
    );
  };

  return (
    <Screen maxWidth={900}>
      <Row style={styles.head}>
        <View style={styles.headText}>
          <SectionTitle>{activeMembership?.inventoryName ?? "Cellar"}</SectionTitle>
          <Title>Import wines</Title>
          <Muted>
            Bring in a spreadsheet export. Column names are matched loosely — Wine, Yr, Color,
            Master Varietal, Qty and Location all line up, and Locations like “C 6-7” or
            “H 9, 11-13” expand into individual slots.
          </Muted>
        </View>
        <Button label="Back" variant="ghost" onPress={() => router.back()} />
      </Row>

      {!canWrite ? (
        <Banner message="Viewers can browse the cellar but cannot import wines." />
      ) : null}

      <Card title="1 · Choose your file">
        <Row gap={theme.space.sm}>
          {Platform.OS === "web" ? <Button label="Choose CSV / TSV file" onPress={pickFile} /> : null}
          <Muted>
            {fileName
              ? `Loaded ${fileName}`
              : Platform.OS === "web"
                ? "Or paste the contents below."
                : "Paste the file contents below on this device."}
          </Muted>
        </Row>

        <View style={styles.group}>
          <SectionTitle>The wine column holds</SectionTitle>
          <Row gap={6}>
            <Chip
              label="The whole name"
              selected={producerSplit === "whole"}
              onPress={() => {
                setProducerSplit("whole");
                if (text.trim()) read(text, undefined, "whole");
              }}
            />
            <Chip
              label="Producer, then name"
              selected={producerSplit === "firstWord"}
              onPress={() => {
                setProducerSplit("firstWord");
                if (text.trim()) read(text, undefined, "firstWord");
              }}
            />
          </Row>
          <Muted>
            Exports often keep producer and wine in one cell. “The whole name” keeps it intact;
            “Producer, then name” splits after the first word.
          </Muted>
        </View>

        <TextField
          label="Paste spreadsheet contents"
          value={text}
          onChangeText={setText}
          placeholder={"Wine,Yr,Color,Master Varietal,Qty,Location\nErath Pinot Noir,2022,Red,Pinot Noir,1,A 3"}
          multiline
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.paste}
        />
        <Button
          label="Read pasted text"
          variant="secondary"
          disabled={!text.trim()}
          onPress={() => read(text)}
        />

        {parsed ? (
          <Muted>
            Detected {parsed.rows.length} data row{parsed.rows.length === 1 ? "" : "s"} ·{" "}
            {delimiterLabel(parsed.delimiter)} · columns: {parsed.headers.join(", ")}
          </Muted>
        ) : null}
      </Card>

      {error ? <Banner message={error} /> : null}

      {importWines.isPending ? <Muted>Reading rows…</Muted> : null}

      {preview ? <PreviewCard data={preview} rows={sample} /> : null}

      {preview && !result ? (
        <Card title="3 · Import">
          <Muted>
            {preview.importedWines} new wine{preview.importedWines === 1 ? "" : "s"} ·{" "}
            {preview.matchedWines} already in this cellar · {preview.bottlesCreated} bottle
            {preview.bottlesCreated === 1 ? "" : "s"}
            {preview.unplacedBottles > 0
              ? ` · ${preview.unplacedBottles} will stay unplaced`
              : ""}
          </Muted>
          <Button
            label={`Import ${preview.bottlesCreated} bottle${preview.bottlesCreated === 1 ? "" : "s"}`}
            loading={importWines.isPending}
            disabled={!canWrite}
            onPress={commit}
          />
          <Muted>
            Nothing is written until you press Import. Rows without a price land at $0.
          </Muted>
        </Card>
      ) : null}

      {result ? (
        <Card title="Imported">
          <Body style={styles.result}>
            {result.importedWines} wine{result.importedWines === 1 ? "" : "s"} created ·{" "}
            {result.matchedWines} matched to existing wines · {result.purchasesCreated} purchase
            {result.purchasesCreated === 1 ? "" : "s"} · {result.bottlesCreated} bottle
            {result.bottlesCreated === 1 ? "" : "s"} added
            {result.unplacedBottles > 0 ? ` · ${result.unplacedBottles} unplaced` : ""}
          </Body>
          <Row gap={theme.space.sm}>
            <Button label="Open inventory" onPress={() => router.push("/inventory")} />
            <Button
              label="Import another"
              variant="secondary"
              onPress={() => {
                setText("");
                setFileName(null);
                setParsed(null);
                setPreview(null);
                setResult(null);
                setError(null);
              }}
            />
          </Row>
        </Card>
      ) : null}
    </Screen>
  );
}

function PreviewCard({ data, rows }: { data: ImportWinesResponse; rows: Record<string, string>[] }) {
  const issues = data.issues.slice(0, 8);
  const unknown = data.unknownLocations.slice(0, 6);

  return (
    <Card title="2 · Preview">
      <Muted>
        {data.totalRows} row{data.totalRows === 1 ? "" : "s"} read
        {data.skippedRows > 0 ? ` · ${data.skippedRows} blank/summary row(s) skipped` : ""} ·{" "}
        {data.importedWines} new wine{data.importedWines === 1 ? "" : "s"} · {data.matchedWines}{" "}
        matched · {data.bottlesCreated} bottle{data.bottlesCreated === 1 ? "" : "s"}
      </Muted>

      {rows.map((row, index) => (
        <Row key={index} gap={theme.space.sm} style={styles.previewRow}>
          <Text style={styles.previewName} numberOfLines={1}>
            {row.Wine ?? Object.values(row)[0]}
          </Text>
          <Muted>
            {[row.Yr, row.Color, row.Qty && `${row.Qty} btl`, row.Location]
              .filter(Boolean)
              .join(" · ")}
          </Muted>
        </Row>
      ))}

      {data.preview.length > 0 ? (
        <View style={styles.mapped}>
          <SectionTitle>Row-by-row mapping</SectionTitle>
          {data.preview.slice(0, 6).map((row) => (
            <MappedRow key={row.row} row={row} />
          ))}
          {data.preview.length > 6 ? (
            <Muted>…and {data.preview.length - 6} more rows.</Muted>
          ) : null}
        </View>
      ) : null}

      {unknown.length > 0 ? (
        <View style={styles.issues}>
          <SectionTitle>Locations not found</SectionTitle>
          <Muted>
            These strings did not match a slot. Create the storage unit (for example “Fridge” with
            shelf “on 5”) or leave the bottles unplaced.
          </Muted>
          <Row gap={6}>
            {unknown.map((entry) => (
              <Badge key={entry.location} label={`${entry.location} ×${entry.count}`} />
            ))}
          </Row>
        </View>
      ) : null}

      {issues.length > 0 ? (
        <View style={styles.issues}>
          <SectionTitle>Warnings</SectionTitle>
          {issues.map((issue, index) => (
            <Text key={index} style={styles.issueLine}>
              Row {issue.row} — {issue.message}
            </Text>
          ))}
          {data.issues.length > issues.length ? (
            <Muted>…and {data.issues.length - issues.length} more warnings.</Muted>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

function MappedRow({ row }: { row: ImportPreviewRow }) {
  return (
    <View style={styles.mappedRow}>
      <Text style={styles.previewName} numberOfLines={1}>
        {wineLabel(row.producer, row.name)}
        {row.vintage ? ` ${row.vintage}` : ""}
      </Text>
      <Muted>
        {row.quantity} btl · {row.varietal} · {row.color.replace("_", " ")}
        {row.slotCodes.length > 0 ? ` → ${row.slotCodes.join(", ")}` : " → unplaced"}
        {row.matchedWine ? " · existing wine" : ""}
      </Muted>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { justifyContent: "space-between", alignItems: "flex-start", gap: theme.space.md },
  headText: { flexShrink: 1, gap: theme.space.xs },
  group: { gap: 6 },
  paste: { minHeight: 140 },
  previewRow: {
    justifyContent: "space-between",
    gap: theme.space.sm,
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  previewName: { color: theme.colors.text, fontSize: theme.font.sm, fontWeight: "600", flexShrink: 1 },
  mapped: { gap: 6 },
  mappedRow: { gap: 2 },
  issues: { gap: 6 },
  issueLine: { color: theme.colors.muted, fontSize: theme.font.xs },
  result: { color: theme.colors.text },
});
