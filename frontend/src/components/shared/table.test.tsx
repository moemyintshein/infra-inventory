import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { DataTable, type Column } from "./table";

interface Row {
  id: string;
  hostname: string;
  status: string;
}

const columns: Array<Column<Row>> = [
  { key: "hostname", header: "Hostname", render: (row) => <span>{row.hostname}</span> },
  { key: "status", header: "Status", render: (row) => <span>{row.status}</span> },
];

describe("DataTable", () => {
  it("renders rows and headers", () => {
    render(
      <MemoryRouter>
        <DataTable columns={columns} rows={[{ id: "1", hostname: "srv-01", status: "active" }]} getRowId={(row) => row.id} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Hostname")).toBeInTheDocument();
    expect(screen.getByText("srv-01")).toBeInTheDocument();
    expect(screen.getByText("active")).toBeInTheDocument();
  });

  it("shows the empty state when there are no rows", () => {
    render(
      <MemoryRouter>
        <DataTable
          columns={columns}
          rows={[]}
          getRowId={(row) => row.id}
          emptyTitle="No assets found"
          emptyDescription="Create an asset to get started."
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("No assets found")).toBeInTheDocument();
    expect(screen.getByText("Create an asset to get started.")).toBeInTheDocument();
  });

  it("shows an error state with a retry action", () => {
    render(
      <MemoryRouter>
        <DataTable columns={columns} rows={[]} getRowId={(row) => row.id} error={new Error("Network unavailable")} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Unable to load data")).toBeInTheDocument();
    expect(screen.getByText("Network unavailable")).toBeInTheDocument();
  });
});
