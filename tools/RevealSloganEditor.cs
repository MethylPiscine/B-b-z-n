using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows.Forms;

public sealed class RevealSlogan
{
    public int[] hp { get; set; }
    public int[] zan { get; set; }
    public int[] enemies { get; set; }
    public int[] round { get; set; }
    public double? weight { get; set; }
    public string sentence { get; set; }

    public void Validate()
    {
        foreach (int[] range in new[] { hp, zan, enemies, round })
        {
            if (range == null || range.Length != 2 || range[0] < 0 || range[1] < range[0])
                throw new FormatException("条件须为非负整数区间 [a,b]，且 a 不大于 b。");
        }
        if (!weight.HasValue || Double.IsNaN(weight.Value) || Double.IsInfinity(weight.Value) || weight.Value < 0)
            throw new FormatException("权重须为非负数字。");
        if (String.IsNullOrWhiteSpace(sentence))
            throw new FormatException("请填写文案。");
    }
}

public static class RevealSloganFile
{
    public static List<RevealSlogan> Read(string path)
    {
        var entries = new JavaScriptSerializer().Deserialize<List<RevealSlogan>>(File.ReadAllText(path, Encoding.UTF8));
        if (entries == null) throw new FormatException("JSON 顶层须为文案数组。");
        foreach (var entry in entries)
        {
            if (entry == null) throw new FormatException("文案条目不能为空。");
            entry.Validate();
        }
        return entries;
    }

    public static void Write(string path, List<RevealSlogan> entries)
    {
        foreach (var entry in entries) entry.Validate();
        var json = new JavaScriptSerializer();
        var lines = entries.Select(entry => "  " + json.Serialize(entry));
        var temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllText(temporary, "[\r\n" + String.Join(",\r\n", lines) + "\r\n]\r\n", new UTF8Encoding(false));
            if (File.Exists(path)) File.Replace(temporary, path, null);
            else File.Move(temporary, path);
        }
        finally
        {
            if (File.Exists(temporary)) File.Delete(temporary);
        }
    }
}

public sealed class RevealSloganEditor : Form
{
    private readonly DataGridView grid = new DataGridView();
    private readonly ToolStripStatusLabel status = new ToolStripStatusLabel();
    private string filePath;

    [STAThread]
    private static void Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        string path = args.Length == 0
            ? Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "..", "js", "data", "reveal-slogans.json"))
            : Path.GetFullPath(args[0]);
        Application.Run(new RevealSloganEditor(path));
    }

    public RevealSloganEditor(string initialPath)
    {
        Text = "波波攒揭晓文案编辑器";
        Font = new Font("Microsoft YaHei UI", 10);
        StartPosition = FormStartPosition.CenterScreen;
        MinimumSize = new Size(850, 420);
        ClientSize = new Size(1080, 570);

        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, RowCount = 4, ColumnCount = 1, Padding = new Padding(12) };
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        Controls.Add(layout);

        var guide = new Label {
            AutoSize = true,
            Margin = new Padding(0, 0, 0, 10),
            Text = "条件填写闭区间 [a,b]，[114,114] 表示不限。权重填 0 可停用。\r\n新增空行后填写数据，按 + 写入 JSON。选中一行按 − 删除，编辑已有行后按保存。"
        };
        layout.Controls.Add(guide, 0, 0);

        var toolbar = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Fill, WrapContents = false };
        AddButton(toolbar, "打开 JSON", OpenFile);
        AddButton(toolbar, "新增", AddRow);
        AddButton(toolbar, "+", () => SaveRows(filePath, -1));
        AddButton(toolbar, "−", RemoveRow);
        AddButton(toolbar, "保存", () => SaveRows(filePath, -1));
        AddButton(toolbar, "另存为", SaveAs);
        layout.Controls.Add(toolbar, 0, 1);

        grid.Dock = DockStyle.Fill;
        grid.AllowUserToAddRows = false;
        grid.AllowUserToDeleteRows = false;
        grid.MultiSelect = false;
        grid.SelectionMode = DataGridViewSelectionMode.FullRowSelect;
        grid.RowHeadersWidth = 38;
        string[] names = { "主视角 HP", "主视角攒数", "剩余敌人数", "当前回合数", "权重", "文案" };
        for (int i = 0; i < names.Length; i++)
        {
            var column = new DataGridViewTextBoxColumn { HeaderText = names[i], SortMode = DataGridViewColumnSortMode.NotSortable };
            if (i == names.Length - 1) column.AutoSizeMode = DataGridViewAutoSizeColumnMode.Fill;
            else column.Width = i == 4 ? 75 : 112;
            grid.Columns.Add(column);
        }
        layout.Controls.Add(grid, 0, 2);
        var statusBar = new StatusStrip { Dock = DockStyle.Fill, SizingGrip = false };
        statusBar.Items.Add(status);
        layout.Controls.Add(statusBar, 0, 3);

        filePath = initialPath;
        if (File.Exists(initialPath)) LoadFile(initialPath);
        else SetStatus("等待保存", initialPath);
    }

    private static void AddButton(FlowLayoutPanel bar, string text, Action action)
    {
        var button = new Button { Text = text, AutoSize = true };
        button.Click += (sender, args) => action();
        bar.Controls.Add(button);
    }

    private void SetStatus(string message, string path)
    {
        status.Text = message + "  " + path;
    }

    private void OpenFile()
    {
        using (var picker = new OpenFileDialog { Filter = "JSON 文案 (*.json)|*.json", FileName = Path.GetFileName(filePath) })
        {
            if (picker.ShowDialog(this) == DialogResult.OK) LoadFile(picker.FileName);
        }
    }

    private void LoadFile(string path)
    {
        try
        {
            var entries = RevealSloganFile.Read(path);
            grid.Rows.Clear();
            foreach (var entry in entries)
                grid.Rows.Add(FormatRange(entry.hp), FormatRange(entry.zan), FormatRange(entry.enemies),
                    FormatRange(entry.round), entry.weight.Value.ToString("G", CultureInfo.InvariantCulture), entry.sentence);
            filePath = path;
            SetStatus("已加载 " + entries.Count + " 条", path);
        }
        catch (Exception error) { ShowError(error); }
    }

    private static string FormatRange(int[] range) { return "[" + range[0] + "," + range[1] + "]"; }

    private static int[] ParseRange(string input)
    {
        var match = Regex.Match(input, @"^\[\s*(\d+)\s*,\s*(\d+)\s*\]$");
        int lower, upper;
        if (!match.Success || !Int32.TryParse(match.Groups[1].Value, out lower)
            || !Int32.TryParse(match.Groups[2].Value, out upper))
            throw new FormatException("条件须写成 [a,b]。");
        return new[] { lower, upper };
    }

    private static RevealSlogan ReadRow(DataGridViewRow row)
    {
        Func<int, string> value = index => Convert.ToString(row.Cells[index].Value).Trim();
        double weight;
        if (!Double.TryParse(value(4), NumberStyles.Float, CultureInfo.InvariantCulture, out weight))
            throw new FormatException("请填写权重，例如 0、1 或 2.5。");
        var entry = new RevealSlogan {
            hp = ParseRange(value(0)), zan = ParseRange(value(1)), enemies = ParseRange(value(2)),
            round = ParseRange(value(3)), weight = weight, sentence = value(5)
        };
        entry.Validate();
        return entry;
    }

    private bool SaveRows(string path, int skipIndex)
    {
        grid.EndEdit();
        try
        {
            var entries = new List<RevealSlogan>();
            foreach (DataGridViewRow row in grid.Rows)
            {
                if (row.Index == skipIndex) continue;
                try { entries.Add(ReadRow(row)); }
                catch (FormatException error) { throw new FormatException("第 " + (row.Index + 1) + " 行：" + error.Message); }
            }
            RevealSloganFile.Write(path, entries);
            filePath = path;
            SetStatus("已保存 " + entries.Count + " 条", path);
            return true;
        }
        catch (Exception error) { ShowError(error); return false; }
    }

    private void AddRow()
    {
        int index = grid.Rows.Add();
        grid.CurrentCell = grid.Rows[index].Cells[0];
        grid.BeginEdit(true);
    }

    private void RemoveRow()
    {
        if (grid.CurrentRow == null) return;
        int index = grid.CurrentRow.Index;
        if (SaveRows(filePath, index)) grid.Rows.RemoveAt(index);
    }

    private void SaveAs()
    {
        using (var picker = new SaveFileDialog { Filter = "JSON 文案 (*.json)|*.json", FileName = Path.GetFileName(filePath) })
        {
            if (picker.ShowDialog(this) == DialogResult.OK) SaveRows(picker.FileName, -1);
        }
    }

    private void ShowError(Exception error)
    {
        MessageBox.Show(this, error.Message, "请检查文案", MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }
}
