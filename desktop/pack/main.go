// pack zips a folder into a zip with forward-slash paths: go run ./pack <folder> <out.zip>
package main

import (
	"archive/zip"
	"io"
	"os"
	"path/filepath"
)

func main() {
	src, out := os.Args[1], os.Args[2]
	f, err := os.Create(out)
	check(err)
	zw := zip.NewWriter(f)
	check(filepath.Walk(src, func(p string, info os.FileInfo, err error) error {
		if err != nil || info.IsDir() {
			return err
		}
		rel, err := filepath.Rel(src, p)
		if err != nil {
			return err
		}
		h, err := zip.FileInfoHeader(info)
		if err != nil {
			return err
		}
		h.Name, h.Method = filepath.ToSlash(rel), zip.Deflate
		w, err := zw.CreateHeader(h)
		if err != nil {
			return err
		}
		r, err := os.Open(p)
		if err != nil {
			return err
		}
		defer r.Close()
		_, err = io.Copy(w, r)
		return err
	}))
	check(zw.Close())
	check(f.Close())
}

func check(err error) {
	if err != nil {
		panic(err)
	}
}
