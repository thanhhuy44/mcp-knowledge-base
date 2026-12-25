import type { ReactNode } from "react";
import { createContext, useContext } from "react";

import { useQuery, type UseQueryResult } from "@tanstack/react-query";

import { orpc } from "@/orpc/client";

import type { SourceDetail } from "../types";

export interface SourceDetailContextType {
  detailQuery: UseQueryResult<SourceDetail, Error>;
}

const SourceDetailContext = createContext<SourceDetailContextType | null>(null);

export interface SourceDetailContextProviderProps {
  sourceId: string;
  children: ReactNode;
}

export const SourceDetailContextProvider = ({
  sourceId,
  children,
}: SourceDetailContextProviderProps): React.ReactNode => {
  const detailQuery = useQuery(
    orpc.source.get.queryOptions({ input: { id: sourceId } }),
  );

  return (
    <SourceDetailContext.Provider value={{ detailQuery }}>
      {children}
    </SourceDetailContext.Provider>
  );
};

export const useSourceDetailContext = (): SourceDetailContextType => {
  const context = useContext(SourceDetailContext);

  if (!context) {
    throw new Error(
      "useSourceDetailContext must be used within a SourceDetailContextProvider",
    );
  }

  return context;
};
