from __future__ import annotations

from datetime import date as date_cls
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def _validate_iso_date(value: str) -> str:
    try:
        date_cls.fromisoformat(value)
    except ValueError as exc:
        raise ValueError("date must be a real ISO calendar date (YYYY-MM-DD)") from exc
    return value


class Biometrics(BaseModel):
    model_config = ConfigDict(extra="forbid")
    resting_hr_bpm: int = Field(ge=30, le=220)
    hrv_rmssd_ms: float = Field(ge=5, le=250)
    spo2_pct: float = Field(ge=80, le=100)
    respiratory_rate_rpm: float = Field(ge=6, le=40)


class Sleep(BaseModel):
    model_config = ConfigDict(extra="forbid")
    duration_hours: float = Field(ge=0, le=16)
    efficiency_pct: float = Field(ge=30, le=100)
    bedtime_hour: float = Field(ge=18, le=30)


class Activity(BaseModel):
    model_config = ConfigDict(extra="forbid")
    steps: int = Field(ge=0, le=100000)
    workout_minutes: int = Field(ge=0, le=600)
    workout_met: float = Field(ge=0, le=20)
    training_load_au: float | None = Field(default=None, ge=0, le=20000)

    @model_validator(mode="after")
    def _fill_training_load(self) -> Activity:
        if self.training_load_au is None:
            self.training_load_au = round(self.workout_minutes * self.workout_met, 1)
        return self


class Nutrition(BaseModel):
    model_config = ConfigDict(extra="forbid")
    calories_in: float = Field(ge=500, le=8000)
    protein_g: float = Field(ge=0, le=400)
    hydration_l: float = Field(ge=0.5, le=10)
    caffeine_mg: float = Field(ge=0, le=1000)
    last_caffeine_hour: float = Field(ge=0, le=24)


class Cognitive(BaseModel):
    model_config = ConfigDict(extra="forbid")
    deep_work_hours: float = Field(ge=0, le=16)
    screen_time_hours: float = Field(ge=0, le=24)
    self_reported_stress_1_10: int = Field(ge=1, le=10)


class DayRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    biometrics: Biometrics
    sleep: Sleep
    activity: Activity
    nutrition: Nutrition
    cognitive: Cognitive

    @field_validator("date")
    @classmethod
    def _check_date(cls, value: str) -> str:
        return _validate_iso_date(value)


class DayRecordResponse(DayRecord):
    """DayRecord with computed activity.training_load_au always present."""

    activity: Activity

    @model_validator(mode="after")
    def _ensure_load(self) -> DayRecordResponse:
        if self.activity.training_load_au is None:
            self.activity.training_load_au = round(self.activity.workout_minutes * self.activity.workout_met, 1)
        return self


class ImportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    records: list[dict] | None = None


Sex = Literal["male", "female", "other"]


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=60)
    sex: Sex | None = None
    age_years: int | None = Field(default=None, ge=13, le=100)
    height_cm: float | None = Field(default=None, ge=120, le=230)
    weight_kg: float | None = Field(default=None, ge=35, le=250)
    wake_hour: float | None = Field(default=None, ge=3, le=12)


class ProfileResponse(BaseModel):
    name: str
    sex: Sex
    age_years: int
    height_cm: float
    weight_kg: float
    wake_hour: float
    updated_at: str


class WhatIfParams(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sleep_hours: float | None = Field(default=None, ge=0, le=14)
    sleep_onset_shift_hours: float | None = Field(default=None, ge=-4, le=5)
    workout_intensity: float | None = Field(default=None, ge=1, le=10)
    workout_met: float | None = Field(default=None, ge=2, le=11)
    workout_minutes: int | None = Field(default=None, ge=0, le=300)
    caloric_delta_kcal: float | None = Field(default=None, ge=-2000, le=2000)
    caffeine_mg: float | None = Field(default=None, ge=0, le=1000)
    caffeine_time_hour: float | None = Field(default=None, ge=0, le=24)
    work_stress_load: int | None = Field(default=None, ge=1, le=10)
    mental_stress_delta: float | None = Field(default=None, ge=-3, le=4)
    horizon_hours: int = Field(default=48, ge=12, le=72)


class WhatIfRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date: str | None = None
    params: WhatIfParams = Field(default_factory=WhatIfParams)

    @field_validator("date")
    @classmethod
    def _check_date(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _validate_iso_date(value)


class CopilotChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    message: str = Field(min_length=1, max_length=1000)
