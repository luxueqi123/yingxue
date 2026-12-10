package main

import (
	"bytes"
	"fmt"
	"go/ast"
	"go/format"
	"go/parser"
	"go/token"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
)

var ledgers = []string{"schemaMigrations", "yingceSchemaMigrations"}

type edit struct {
	start, end int
	text       []byte
}

type migration struct {
	name, canonical string
	version         int64
	source          []byte
	versionEnd      int
	versionStart    int
}

type ledger struct {
	start, end int
	entries    []migration
}

type migrations struct {
	source      []byte
	version     edit
	mainVersion int64
	ledgers     map[string]ledger
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(args []string) error {
	if len(args) == 3 && args[0] == "check-ledgers" {
		return checkLedgerPrefixes(args[1], args[2])
	}
	if len(args) >= 4 && args[0] == "normalize" {
		for _, path := range args[3:] {
			source, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			next, err := normalizeImports(source, args[1], args[2])
			if err != nil {
				return fmt.Errorf("%s: %w", path, err)
			}
			if !bytes.Equal(source, next) {
				if err := os.WriteFile(path, next, 0o644); err != nil {
					return err
				}
			}
		}
		return nil
	}
	if len(args) != 6 || (args[0] != "merge-ledgers" && args[0] != "merge-go") {
		return fmt.Errorf("expected merge-ledgers|merge-go OLD_MODULE NEW_MODULE BASE OURS THEIRS, or normalize OLD_MODULE NEW_MODULE FILES")
	}
	var sources [][]byte
	for _, path := range args[3:] {
		source, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		normalized, err := normalizeImports(source, args[1], args[2])
		if err != nil {
			return err
		}
		sources = append(sources, normalized)
	}
	merge := mergeSource
	if args[0] == "merge-ledgers" {
		merge = mergeLedgers
	}
	result, err := merge(sources[0], sources[1], sources[2])
	if err != nil {
		return err
	}
	result, err = format.Source(result)
	if err != nil {
		return err
	}
	_, err = os.Stdout.Write(result)
	return err
}

func normalizeImports(source []byte, from, to string) ([]byte, error) {
	if from == to || from == "" || to == "" || !bytes.Contains(source, []byte(from)) {
		return source, nil
	}
	positions := token.NewFileSet()
	file, err := parser.ParseFile(positions, "source.go", source, parser.ImportsOnly)
	if err != nil {
		return nil, err
	}
	var edits []edit
	for _, decl := range file.Imports {
		path, err := strconv.Unquote(decl.Path.Value)
		if err != nil {
			return nil, err
		}
		if path == from || strings.HasPrefix(path, from+"/") {
			edits = append(edits, edit{positions.Position(decl.Path.Pos()).Offset, positions.Position(decl.Path.End()).Offset, []byte(strconv.Quote(to + strings.TrimPrefix(path, from)))})
		}
	}
	return apply(source, edits), nil
}

func apply(source []byte, edits []edit) []byte {
	slices.SortFunc(edits, func(a, b edit) int { return b.start - a.start })
	for _, change := range edits {
		next := make([]byte, 0, len(source)+len(change.text)-(change.end-change.start))
		next = append(next, source[:change.start]...)
		next = append(next, change.text...)
		source = append(next, source[change.end:]...)
	}
	return source
}

func mergeSource(base, left, right []byte) ([]byte, error) {
	root, err := os.MkdirTemp("", "yingxue-go-merge-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(root)
	args := []string{"merge-file", "--stdout", "--diff-algorithm=histogram"}
	for i, source := range [][]byte{left, base, right} {
		path := filepath.Join(root, strconv.Itoa(i))
		if err := os.WriteFile(path, source, 0o600); err != nil {
			return nil, err
		}
		args = append(args, path)
	}
	return exec.Command("git", args...).Output()
}

func readMigrations(source []byte, allowEmpty bool) (migrations, error) {
	result := migrations{source: source, ledgers: map[string]ledger{}}
	positions := token.NewFileSet()
	file, err := parser.ParseFile(positions, "migrations.go", source, 0)
	if err != nil {
		return result, err
	}
	for _, item := range file.Decls {
		decl, ok := item.(*ast.GenDecl)
		if !ok || (decl.Tok != token.VAR && decl.Tok != token.CONST) {
			continue
		}
		for _, raw := range decl.Specs {
			spec := raw.(*ast.ValueSpec)
			if len(spec.Names) != 1 || len(spec.Values) != 1 {
				continue
			}
			name := spec.Names[0].Name
			if name == "CurrentSchemaVersion" {
				value, ok := spec.Values[0].(*ast.BasicLit)
				if !ok || value.Kind != token.INT {
					return result, fmt.Errorf("nonliteral CurrentSchemaVersion")
				}
				result.mainVersion, err = strconv.ParseInt(value.Value, 10, 64)
				if err != nil {
					return result, err
				}
				result.version = edit{start: positions.Position(value.Pos()).Offset, end: positions.Position(value.End()).Offset}
			}
			if !slices.Contains(ledgers, name) {
				continue
			}
			array, ok := spec.Values[0].(*ast.CompositeLit)
			if !ok {
				return result, fmt.Errorf("nonliteral ledger %s", name)
			}
			book := ledger{start: positions.Position(array.Lbrace).Offset + 1, end: positions.Position(array.Rbrace).Offset}
			for _, item := range array.Elts {
				entry, err := readEntry(positions, source, item)
				if err != nil {
					return result, err
				}
				if len(book.entries) > 0 && entry.version <= book.entries[len(book.entries)-1].version {
					return result, fmt.Errorf("out of order ledger %s", name)
				}
				book.entries = append(book.entries, entry)
			}
			result.ledgers[name] = book
		}
	}
	if len(result.ledgers) != len(ledgers) || result.version.end == 0 {
		return result, fmt.Errorf("migration ledger declarations are missing")
	}
	main := result.ledgers[ledgers[0]].entries
	if !allowEmpty && (len(main) == 0 || main[len(main)-1].version != result.mainVersion) {
		return result, fmt.Errorf("CurrentSchemaVersion must match the main ledger")
	}
	return result, nil
}

func readEntry(positions *token.FileSet, source []byte, item ast.Expr) (migration, error) {
	var result migration
	entry, ok := item.(*ast.CompositeLit)
	if !ok {
		return result, fmt.Errorf("expected a migration literal")
	}
	start := positions.Position(entry.Pos()).Offset
	result.source = source[start:positions.Position(entry.End()).Offset]
	for _, raw := range entry.Elts {
		pair, ok := raw.(*ast.KeyValueExpr)
		if !ok {
			return result, fmt.Errorf("expected keyed migration fields")
		}
		key, ok := pair.Key.(*ast.Ident)
		if !ok {
			continue
		}
		field := pair.Value
		if key.Name == "name" || key.Name == "version" {
			if ref, ok := field.(*ast.Ident); ok && ref.Obj != nil && ref.Obj.Kind == ast.Con {
				if declaration, ok := ref.Obj.Decl.(*ast.ValueSpec); ok && len(declaration.Names) == 1 && len(declaration.Values) == 1 {
					field = declaration.Values[0]
				}
			}
		}
		value, ok := field.(*ast.BasicLit)
		if !ok {
			continue
		}
		var err error
		switch key.Name {
		case "name":
			result.name, err = strconv.Unquote(value.Value)
		case "version":
			result.version, err = strconv.ParseInt(value.Value, 10, 64)
			result.versionStart = positions.Position(pair.Value.Pos()).Offset - start
			result.versionEnd = positions.Position(pair.Value.End()).Offset - start
		}
		if err != nil {
			return result, err
		}
	}
	if result.name == "" || result.version <= 0 {
		return result, fmt.Errorf("expected a positive integer version and a string name for each migration")
	}
	var canonical bytes.Buffer
	if err := format.Node(&canonical, positions, entry); err != nil {
		return result, err
	}
	result.canonical = canonical.String()
	return result, nil
}

func mergeLedgers(base, left, right []byte) ([]byte, error) {
	previous, err := readMigrations(base, false)
	if err != nil {
		return nil, err
	}
	ours, err := readMigrations(left, false)
	if err != nil {
		return nil, err
	}
	theirs, err := readMigrations(right, false)
	if err != nil {
		return nil, err
	}
	merged, err := mergeSource(withoutLedgers(previous), withoutLedgers(ours), withoutLedgers(theirs))
	if err != nil {
		return nil, fmt.Errorf("migration implementations still conflict: %w", err)
	}
	result, err := readMigrations(merged, true)
	if err != nil {
		return nil, err
	}
	var edits []edit
	for _, name := range ledgers {
		ancestor, local, incoming := previous.ledgers[name], ours.ledgers[name], theirs.ledgers[name]
		count := len(ancestor.entries)
		if len(incoming.entries) < count || !slices.EqualFunc(ancestor.entries, incoming.entries[:count], sameMigration) {
			return nil, fmt.Errorf("upstream changed published %s entries", name)
		}
		var version int64
		if len(local.entries) > 0 {
			version = local.entries[len(local.entries)-1].version
		}
		body := bytes.NewBuffer(bytes.Clone(bytes.TrimRight(ours.source[local.start:local.end], "\t \n\r")))
		seen := map[string]bool{}
		for _, entry := range local.entries {
			seen[entry.name] = true
		}
		for _, entry := range incoming.entries[count:] {
			if seen[entry.name] {
				return nil, fmt.Errorf("migration %s already exists in the Yingxue ledger", entry.name)
			}
			seen[entry.name] = true
			version++
			body.WriteString("\n\t")
			body.Write(apply(entry.source, []edit{{entry.versionStart, entry.versionEnd, []byte(strconv.FormatInt(version, 10))}}))
			body.WriteByte(',')
		}
		body.WriteByte('\n')
		book := result.ledgers[name]
		edits = append(edits, edit{book.start, book.end, body.Bytes()})
		if name == ledgers[0] {
			edits = append(edits, edit{result.version.start, result.version.end, []byte(strconv.FormatInt(version, 10))})
		}
	}
	return apply(merged, edits), nil
}

func withoutLedgers(file migrations) []byte {
	edits := []edit{{file.version.start, file.version.end, []byte("0")}}
	for _, book := range file.ledgers {
		edits = append(edits, edit{book.start, book.end, nil})
	}
	return apply(file.source, edits)
}

func sameMigration(a, b migration) bool {
	return a.version == b.version && a.name == b.name && a.canonical == b.canonical
}

func checkLedgerPrefixes(beforePath, afterPath string) error {
	beforeBytes, err := os.ReadFile(beforePath)
	if err != nil {
		return err
	}
	afterBytes, err := os.ReadFile(afterPath)
	if err != nil {
		return err
	}
	before, err := readMigrations(beforeBytes, false)
	if err != nil {
		return err
	}
	after, err := readMigrations(afterBytes, false)
	if err != nil {
		return err
	}
	for _, name := range ledgers {
		old, next := before.ledgers[name].entries, after.ledgers[name].entries
		if len(next) < len(old) || !slices.EqualFunc(old, next[:len(old)], sameMigration) {
			return fmt.Errorf("published entries in %s must be preserved", name)
		}
	}
	return nil
}
