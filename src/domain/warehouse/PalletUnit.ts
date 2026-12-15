// src/domain/warehouse/PalletUnit.ts
export interface PalletDimensions {
  readonly widthMeters: number;
  readonly lengthMeters: number;
  readonly heightMeters: number;
}

export interface PalletUnitProps {
  readonly id: string;
  readonly sku: string;
  readonly weightKg: number;
  readonly dimensions: PalletDimensions;
  readonly centerOfGravityOffsetRatio?: {
    readonly x?: number;
    readonly z?: number;
  };
}

export class PalletUnit {
  public readonly id: string;
  public readonly sku: string;
  public readonly weightKg: number;
  public readonly dimensions: PalletDimensions;
  public readonly cgOffsetXRatio: number;
  public readonly cgOffsetZRatio: number;

  constructor(props: PalletUnitProps) {
    if (!props.id.trim()) {
      throw new Error("PalletUnit requires a non-empty id");
    }
    if (!props.sku.trim()) {
      throw new Error("PalletUnit requires a non-empty sku");
    }
    if (props.weightKg <= 0) {
      throw new Error(
        `PalletUnit "${props.id}" weightKg must be greater than 0`,
      );
    }

    this.id = props.id;
    this.sku = props.sku;
    this.weightKg = props.weightKg;
    this.dimensions = {
      widthMeters: props.dimensions.widthMeters,
      lengthMeters: props.dimensions.lengthMeters,
      heightMeters: props.dimensions.heightMeters,
    };
    this.cgOffsetXRatio = props.centerOfGravityOffsetRatio?.x ?? 0;
    this.cgOffsetZRatio = props.centerOfGravityOffsetRatio?.z ?? 0;
  }
}
