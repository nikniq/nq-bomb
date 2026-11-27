<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('password')->nullable()->change();
            $table->string('google_id')->nullable()->unique()->after('password');
            $table->string('nikniq_id')->nullable()->unique()->after('google_id');
            $table->string('avatar')->nullable()->after('nikniq_id');
            $table->unsignedInteger('best_score')->default(0)->index()->after('avatar');
            $table->unsignedSmallInteger('best_level')->default(0)->after('best_score');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropUnique(['google_id']);
            $table->dropUnique(['nikniq_id']);
            $table->dropIndex(['best_score']);
            $table->dropColumn(['google_id', 'nikniq_id', 'avatar', 'best_score', 'best_level']);
        });
    }
};
